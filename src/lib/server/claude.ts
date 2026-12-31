import Anthropic from "@anthropic-ai/sdk";
import {
  ModelError,
  type ModelErrorKind,
  type StructuredModel,
  type StructuredRequest,
} from "./model";

/** The Claude model used for both structured calls. */
export const CLAUDE_MODEL = "claude-sonnet-5-6";

/** Per-request timeout passed to the SDK (two calls happen per user request). */
const REQUEST_TIMEOUT_MS = 30_000;
/** One SDK-level retry for transient connection/429 failures. */
const MAX_RETRIES = 1;

function parseRetryAfter(headers: Headers | undefined): number | undefined {
  const raw = headers?.get("retry-after");
  if (!raw) return undefined;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds > 0) return Math.ceil(seconds);
  const date = Date.parse(raw);
  if (Number.isFinite(date)) {
    const delta = Math.ceil((date - Date.now()) / 1000);
    return delta > 0 ? delta : undefined;
  }
  return undefined;
}

/** Maps SDK/network failures to our small set of error kinds. */
function mapClaudeError(error: unknown, signal?: AbortSignal): ModelError {
  if (error instanceof ModelError) return error;

  const detail = error instanceof Error ? error.message : String(error);

  if (
    signal?.aborted ||
    error instanceof Anthropic.APIUserAbortError ||
    error instanceof Anthropic.APIConnectionTimeoutError
  ) {
    return new ModelError("timeout", `Claude request timed out or was aborted: ${detail}`);
  }

  if (error instanceof Anthropic.CredentialsError) {
    return new ModelError("auth", `Claude credentials error: ${detail}`);
  }

  if (error instanceof Anthropic.RateLimitError) {
    return new ModelError("rate_limit", `Claude rate limit: ${detail}`, {
      retryAfterSeconds: parseRetryAfter(error.headers),
    });
  }

  if (error instanceof Anthropic.APIConnectionError) {
    return new ModelError("unavailable", `Could not reach Claude: ${detail}`);
  }

  if (error instanceof Anthropic.APIError) {
    const status = error.status;
    if (status === 401 || status === 403) {
      return new ModelError("auth", `Claude authentication failed (${status}): ${detail}`);
    }
    if (status === 429) {
      return new ModelError("rate_limit", `Claude rate limit: ${detail}`, {
        retryAfterSeconds: parseRetryAfter(error.headers),
      });
    }
    if (status === 408 || status === 504) {
      return new ModelError("timeout", `Claude timed out (${status}): ${detail}`);
    }
    return new ModelError("unavailable", `Claude request failed (${status ?? "unknown"}): ${detail}`);
  }

  return new ModelError("unavailable", `Unexpected Claude client error: ${detail}`);
}

/** Extracts the JSON payload from a structured-output message. */
function extractJson(message: Anthropic.Message): unknown {
  if (message.stop_reason === "refusal") {
    throw new ModelError("refusal", "Claude refused to answer the request.");
  }
  if (message.stop_reason === "max_tokens") {
    throw new ModelError("invalid_output", "Claude output was truncated before it was complete.");
  }

  const text = message.content
    .filter(
      (block): block is Anthropic.TextBlock =>
        block.type === "text" && typeof (block as { text?: unknown }).text === "string",
    )
    .map((block) => block.text)
    .join("")
    .trim();

  if (!text) {
    throw new ModelError("invalid_output", "Claude returned no text content.");
  }

  // Structured outputs should be pure JSON; tolerate a wrapping code fence.
  const unfenced = text.startsWith("```")
    ? text.replace(/^```[a-zA-Z0-9_-]*\s*\n?/, "").replace(/\n?```\s*$/, "")
    : text;

  try {
    return JSON.parse(unfenced) as unknown;
  } catch {
    throw new ModelError("invalid_output", "Claude output was not valid JSON.");
  }
}

/**
 * Real model backed by the Anthropic SDK's structured-output mode
 * (`output_config.format` with a JSON schema). Server-only: the API key
 * never reaches the browser bundle.
 */
export function createClaudeModel(apiKey: string): StructuredModel {
  const client = new Anthropic({
    apiKey,
    timeout: REQUEST_TIMEOUT_MS,
    maxRetries: MAX_RETRIES,
  });

  return {
    async generateJson(request: StructuredRequest): Promise<unknown> {
      let message: Anthropic.Message;
      try {
        message = await client.messages.create(
          {
            model: CLAUDE_MODEL,
            max_tokens: request.maxTokens,
            system: request.system,
            messages: [{ role: "user", content: request.prompt }],
            output_config: {
              format: {
                type: "json_schema",
                schema: request.schema,
              },
            },
          },
          request.signal ? { signal: request.signal } : undefined,
        );
      } catch (error) {
        throw mapClaudeError(error, request.signal);
      }

      try {
        return extractJson(message);
      } catch (error) {
        if (error instanceof ModelError) throw error;
        const kind: ModelErrorKind = "invalid_output";
        throw new ModelError(kind, "Could not read Claude's structured response.");
      }
    },
  };
}
