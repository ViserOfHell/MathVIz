import { MAX_PROMPT_LENGTH, type ApiErrorPayload } from "../interpret";
import { getClientKey, type RateLimitResult } from "../rate-limit";
import { interpretPrompt } from "./interpret";
import { ModelError, type StructuredModel } from "./model";

/** Requests per client IP inside one window. */
export const RATE_LIMIT = { limit: 10, windowMs: 60_000 } as const;

/** Largest accepted request body (the prompt itself is at most 500 chars). */
export const MAX_BODY_BYTES = 4096;

/** Total time budget for the two Claude calls together. */
const DEFAULT_TIMEOUT_MS = 55_000;

export interface InterpretHandlerDeps {
  /** Returns a configured model, or null when the API key is missing. */
  getModel: () => StructuredModel | null;
  rateLimiter: { check(key: string): RateLimitResult };
  /** Override for tests. */
  timeoutMs?: number;
}

const GENERIC_PLAN_MESSAGE =
  "The assistant couldn't turn that into something MathViz can plot. Try naming the function explicitly, for example: plot x^2 - 4x + 3.";

function jsonResponse(
  status: number,
  body: unknown,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...extraHeaders,
    },
  });
}

function errorResponse(
  status: number,
  code: string,
  message: string,
  retryAfterSeconds?: number,
): Response {
  const payload: ApiErrorPayload = {
    error: {
      code,
      message,
      ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
    },
  };
  const headers: Record<string, string> = {};
  if (retryAfterSeconds !== undefined) {
    headers["retry-after"] = String(retryAfterSeconds);
  }
  return jsonResponse(status, payload, headers);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads the body while enforcing a hard byte cap (never buffers more). */
async function readBodyWithLimit(
  request: Request,
  maxBytes: number,
): Promise<string | null> {
  const declared = request.headers.get("content-length");
  if (declared !== null) {
    const length = Number(declared);
    if (Number.isFinite(length) && length > maxBytes) return null;
  }

  const stream = request.body;
  if (!stream) return "";

  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value || value.byteLength === 0) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      try {
        await reader.cancel();
      } catch {
        // Ignore: the body is being discarded anyway.
      }
      return null;
    }
    chunks.push(value);
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

function specForModelError(error: ModelError): {
  status: number;
  code: string;
  message: string;
  retryAfterSeconds?: number;
} {
  switch (error.kind) {
    case "timeout":
      return {
        status: 504,
        code: "ai_timeout",
        message: "The assistant took too long to respond. Please try again.",
      };
    case "rate_limit":
      return {
        status: 503,
        code: "ai_busy",
        message: "The assistant is busy right now. Please wait a moment and try again.",
        retryAfterSeconds: error.retryAfterSeconds,
      };
    case "auth":
      return {
        status: 503,
        code: "ai_unconfigured",
        message:
          "The AI service rejected this server's credentials. Check ANTHROPIC_API_KEY and restart the app.",
      };
    case "refusal":
      return {
        status: 422,
        code: "ai_refused",
        message:
          "The assistant couldn't handle that request. Try rephrasing it as a request about functions of x.",
      };
    case "invalid_output":
      return {
        status: 502,
        code: "ai_invalid_output",
        message: "The assistant sent back an unexpected response. Please try again.",
      };
    case "invalid_plan":
      return {
        status: 422,
        code: "ai_could_not_interpret",
        message: error.userMessage ?? GENERIC_PLAN_MESSAGE,
      };
    case "unavailable":
    default:
      return {
        status: 503,
        code: "ai_unavailable",
        message: "The assistant is temporarily unavailable. Please try again in a moment.",
      };
  }
}

/**
 * Request pipeline for `POST /api/interpret`: rate limit → body validation →
 * prompt validation → configuration check → two-step Claude pipeline.
 *
 * Kept separate from the route file so the whole flow can be tested with a
 * fake model. Every error response uses the same friendly JSON shape.
 */
export async function handleInterpretRequest(
  request: Request,
  deps: InterpretHandlerDeps,
): Promise<Response> {
  const clientKey = getClientKey(request.headers);
  const limit = deps.rateLimiter.check(clientKey);
  if (!limit.allowed) {
    return errorResponse(
      429,
      "rate_limited",
      "Too many requests. Please wait a moment and try again.",
      limit.retryAfterSeconds,
    );
  }

  let rawBody: string | null;
  try {
    rawBody = await readBodyWithLimit(request, MAX_BODY_BYTES);
  } catch {
    return errorResponse(400, "invalid_request", "Couldn't read the request. Please try again.");
  }
  if (rawBody === null) {
    return errorResponse(413, "invalid_request", "That request is too large.");
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody) as unknown;
  } catch {
    return errorResponse(400, "invalid_request", "The request body must be valid JSON.");
  }
  if (!isRecord(body) || typeof body.prompt !== "string") {
    return errorResponse(400, "invalid_request", "Include a prompt string in the request body.");
  }

  const prompt = body.prompt.trim();
  if (!prompt) {
    return errorResponse(400, "invalid_request", "Type a request first.");
  }
  if (prompt.length > MAX_PROMPT_LENGTH) {
    return errorResponse(
      400,
      "invalid_request",
      `Requests can be up to ${MAX_PROMPT_LENGTH} characters.`,
    );
  }

  const model = deps.getModel();
  if (!model) {
    return errorResponse(
      503,
      "ai_unconfigured",
      "AI requests aren't configured on this server yet. Add ANTHROPIC_API_KEY to the environment and restart the app.",
    );
  }

  try {
    const result = await interpretPrompt(prompt, model, {
      signal: AbortSignal.timeout(deps.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
    return jsonResponse(200, result);
  } catch (error) {
    if (error instanceof ModelError) {
      // Internal detail stays in the server log; the client gets a friendly message.
      console.warn(`[api/interpret] ${error.kind}: ${error.message}`);
      const spec = specForModelError(error);
      return errorResponse(spec.status, spec.code, spec.message, spec.retryAfterSeconds);
    }
    console.error(
      "[api/interpret] unexpected error:",
      error instanceof Error ? error.name : "unknown",
    );
    return errorResponse(
      500,
      "internal_error",
      "Something went wrong on the server. Please try again.",
    );
  }
}
