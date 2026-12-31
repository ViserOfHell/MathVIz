import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SlidingWindowRateLimiter, getClientKey } from "@/lib/rate-limit";
import {
  MAX_BODY_BYTES,
  handleInterpretRequest,
  type InterpretHandlerDeps,
} from "@/lib/server/handler";
import { ModelError, type StructuredModel, type StructuredRequest } from "@/lib/server/model";
import { MAX_PROMPT_LENGTH } from "@/lib/interpret";

class FakeModel implements StructuredModel {
  readonly requests: StructuredRequest[] = [];
  private readonly replies: Array<unknown | Error>;

  constructor(replies: Array<unknown | Error>) {
    this.replies = [...replies];
  }

  async generateJson(request: StructuredRequest): Promise<unknown> {
    this.requests.push(request);
    if (this.replies.length === 0) throw new Error("FakeModel: no queued reply");
    const next = this.replies.shift();
    if (next instanceof Error) throw next;
    return next;
  }
}

const OK_PLAN = {
  functions: ["x^2 - 4x + 3"],
  xRange: { min: -10, max: 10 },
  focus: ["graph", "roots"],
  language: "en",
};

function makeRequest(body: string, headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/interpret", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.7", ...headers },
    body,
  });
}

function depsFor(
  model: StructuredModel | null,
  overrides: Partial<InterpretHandlerDeps> = {},
): InterpretHandlerDeps {
  return {
    getModel: () => model,
    rateLimiter: new SlidingWindowRateLimiter({ limit: 10, windowMs: 60_000 }),
    ...overrides,
  };
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  return (await response.json()) as Record<string, unknown>;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("POST /api/interpret handler", () => {
  it("returns the interpreted plan, explanation and computed analysis", async () => {
    const model = new FakeModel([
      OK_PLAN,
      { explanation: "f1(x) has roots at (1, 0) and (3, 0) and a minimum at (2, -1)." },
    ]);
    const response = await handleInterpretRequest(
      makeRequest(JSON.stringify({ prompt: "show x squared minus 4x plus 3 and its roots" })),
      depsFor(model),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("cache-control")).toBe("no-store");

    const body = await readJson(response);
    expect(body.functions).toEqual(["x^2 - 4x + 3"]);
    expect(body.xRange).toEqual({ min: -10, max: 10 });
    expect(body.focus).toEqual(["graph", "roots"]);
    expect(body.language).toBe("en");
    expect(body.explanation).toContain("roots at (1, 0) and (3, 0)");
    const analysis = body.analysis as {
      functions: Array<{ roots: Array<{ x: number }>; extrema: Array<{ x: number; y: number; kind: string }> }>;
    };
    const roots = analysis.functions[0].roots.map((r) => r.x);
    expect(roots).toHaveLength(2);
    expect(roots[0]).toBeCloseTo(1, 9);
    expect(roots[1]).toBeCloseTo(3, 9);
    expect(analysis.functions[0].extrema[0].kind).toBe("minimum");
    expect(analysis.functions[0].extrema[0].x).toBeCloseTo(2, 9);
    expect(analysis.functions[0].extrema[0].y).toBeCloseTo(-1, 9);
  });

  it("rejects malformed JSON, missing or empty prompts and over-long prompts", async () => {
    const model = new FakeModel([OK_PLAN, { explanation: "ok" }]);
    const deps = depsFor(model);

    const invalidJson = await handleInterpretRequest(makeRequest("{not json"), deps);
    expect(invalidJson.status).toBe(400);
    expect(await readJson(invalidJson)).toMatchObject({ error: { code: "invalid_request" } });

    const missing = await handleInterpretRequest(makeRequest(JSON.stringify({ question: "x" })), deps);
    expect(missing.status).toBe(400);
    expect(await readJson(missing)).toMatchObject({ error: { code: "invalid_request" } });

    const wrongType = await handleInterpretRequest(makeRequest(JSON.stringify({ prompt: 42 })), deps);
    expect(wrongType.status).toBe(400);

    const blank = await handleInterpretRequest(makeRequest(JSON.stringify({ prompt: "   " })), deps);
    expect(blank.status).toBe(400);
    expect(await readJson(blank)).toMatchObject({
      error: { code: "invalid_request", message: "Type a request first." },
    });

    const tooLong = await handleInterpretRequest(
      makeRequest(JSON.stringify({ prompt: "a".repeat(MAX_PROMPT_LENGTH + 1) })),
      deps,
    );
    expect(tooLong.status).toBe(400);
    const tooLongBody = await readJson(tooLong);
    expect(JSON.stringify(tooLongBody)).toContain(String(MAX_PROMPT_LENGTH));
    expect(model.requests).toHaveLength(0);
  });

  it("accepts a prompt of exactly the maximum length", async () => {
    const model = new FakeModel([OK_PLAN, { explanation: "ok" }]);
    const response = await handleInterpretRequest(
      makeRequest(JSON.stringify({ prompt: "a".repeat(MAX_PROMPT_LENGTH) })),
      depsFor(model),
    );
    expect(response.status).toBe(200);
  });

  it("rejects bodies above the byte cap with 413", async () => {
    const model = new FakeModel([OK_PLAN, { explanation: "ok" }]);
    const huge = JSON.stringify({ prompt: "x", padding: "a".repeat(MAX_BODY_BYTES) });
    expect(Buffer.byteLength(huge)).toBeGreaterThan(MAX_BODY_BYTES);
    const response = await handleInterpretRequest(makeRequest(huge), depsFor(model));
    expect(response.status).toBe(413);
    expect(await readJson(response)).toMatchObject({ error: { code: "invalid_request" } });
    expect(model.requests).toHaveLength(0);
  });

  it("rejects an oversized declared Content-Length without reading the body", async () => {
    const model = new FakeModel([OK_PLAN, { explanation: "ok" }]);
    const request = makeRequest(JSON.stringify({ prompt: "x" }), {
      "content-length": String(MAX_BODY_BYTES + 1),
    });
    const response = await handleInterpretRequest(request, depsFor(model));
    expect(response.status).toBe(413);
  });

  it("returns 503 ai_unconfigured when no API key is configured", async () => {
    const response = await handleInterpretRequest(
      makeRequest(JSON.stringify({ prompt: "plot x" })),
      depsFor(null),
    );
    expect(response.status).toBe(503);
    expect(await readJson(response)).toMatchObject({ error: { code: "ai_unconfigured" } });
  });

  it("rate limits per client IP with 429 and Retry-After", async () => {
    let now = 1_000_000;
    const limiter = new SlidingWindowRateLimiter({
      limit: 2,
      windowMs: 60_000,
      now: () => now,
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    // Stateless model: answers every interpretation call with OK_PLAN and
    // every explanation call with text.
    const calls: string[] = [];
    const scripted: StructuredModel = {
      async generateJson(request) {
        calls.push(request.system);
        return calls.length % 2 === 1 ? OK_PLAN : { explanation: "ok" };
      },
    };
    const deps: InterpretHandlerDeps = { getModel: () => scripted, rateLimiter: limiter };

    const body = JSON.stringify({ prompt: "plot x^2" });
    const first = await handleInterpretRequest(makeRequest(body), deps);
    const second = await handleInterpretRequest(makeRequest(body), deps);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);

    now += 20_000;
    const blocked = await handleInterpretRequest(makeRequest(body), deps);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBe("40");
    expect(await readJson(blocked)).toEqual({
      error: {
        code: "rate_limited",
        message: "Too many requests. Please wait a moment and try again.",
        retryAfterSeconds: 40,
      },
    });

    // Another client is unaffected.
    const other = await handleInterpretRequest(
      makeRequest(body, { "x-forwarded-for": "198.51.100.9" }),
      deps,
    );
    expect(other.status).toBe(200);

    // After the window has passed the first client is allowed again.
    now += 40_000;
    const later = await handleInterpretRequest(makeRequest(body), deps);
    expect(later.status).toBe(200);
  });

  const modelErrorCases: Array<[ModelError, number, string]> = [
    [new ModelError("timeout", "secret upstream timeout detail"), 504, "ai_timeout"],
    [new ModelError("rate_limit", "secret 429 detail", { retryAfterSeconds: 12 }), 503, "ai_busy"],
    [new ModelError("auth", "secret 401 detail"), 503, "ai_unconfigured"],
    [new ModelError("refusal", "secret refusal detail"), 422, "ai_refused"],
    [new ModelError("invalid_output", "secret JSON detail"), 502, "ai_invalid_output"],
    [new ModelError("unavailable", "secret 529 detail"), 503, "ai_unavailable"],
    [new ModelError("invalid_plan", "secret plan detail"), 422, "ai_could_not_interpret"],
  ];

  it.each(modelErrorCases)(
    "maps %#: model error to a friendly response without internal details",
    async (error, status, code) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const model = new FakeModel([error]);
    const response = await handleInterpretRequest(
      makeRequest(JSON.stringify({ prompt: "plot x^2" })),
      depsFor(model),
    );
    expect(response.status).toBe(status);
    const payload = await readJson(response);
    const errorPayload = payload.error as { code: string; message: string; retryAfterSeconds?: number };
    expect(errorPayload.code).toBe(code);
    expect(errorPayload.message.length).toBeGreaterThan(10);
    expect(errorPayload.message).not.toContain("secret");
    if (error.retryAfterSeconds !== undefined) {
      expect(errorPayload.retryAfterSeconds).toBe(12);
      expect(response.headers.get("retry-after")).toBe("12");
    } else {
      expect(errorPayload.retryAfterSeconds).toBeUndefined();
      expect(response.headers.get("retry-after")).toBeNull();
    }
  });

  it("passes the model's user-safe invalid_plan message through", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const model = new FakeModel([
      { functions: [], xRange: { min: -10, max: 10 }, focus: [], language: "en" },
    ]);
    const response = await handleInterpretRequest(
      makeRequest(JSON.stringify({ prompt: "write a poem" })),
      depsFor(model),
    );
    expect(response.status).toBe(422);
    const payload = await readJson(response);
    expect((payload.error as { code: string }).code).toBe("ai_could_not_interpret");
    expect((payload.error as { message: string }).message).toMatch(/couldn't turn that into something MathViz can plot/i);
  });

  it("hides unexpected errors behind a generic 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const exploding: StructuredModel = {
      async generateJson() {
        throw new Error("socket hang up: secret internal detail");
      },
    };
    const response = await handleInterpretRequest(
      makeRequest(JSON.stringify({ prompt: "plot x" })),
      depsFor(exploding),
    );
    expect(response.status).toBe(500);
    const payload = await readJson(response);
    expect(payload.error).toMatchObject({ code: "internal_error" });
    expect(JSON.stringify(payload)).not.toContain("secret");

    // A non-Error throw is also contained.
    const weird: StructuredModel = {
      async generateJson() {
        throw "secret string failure";
      },
    };
    const second = await handleInterpretRequest(
      makeRequest(JSON.stringify({ prompt: "plot x" })),
      depsFor(weird),
    );
    expect(second.status).toBe(500);
    expect(JSON.stringify(await readJson(second))).not.toContain("secret");
  });
});

describe("rate limiter internals", () => {
  it("allows exactly `limit` requests per window and reports remaining", () => {
    let now = 0;
    const limiter = new SlidingWindowRateLimiter({ limit: 3, windowMs: 1_000, now: () => now });
    const results = [0, 100, 200, 300].map(() => limiter.check("a"));
    expect(results.map((r) => r.allowed)).toEqual([true, true, true, false]);
    expect(results.map((r) => r.remaining)).toEqual([2, 1, 0, 0]);
    expect(results[3].retryAfterSeconds).toBe(1); // oldest (t=0) leaves at t=1000; now=300 → 0.7s → ceil 1

    now = 1_001;
    expect(limiter.check("a").allowed).toBe(true);
  });

  it("tracks keys independently and resets", () => {
    const now = 0;
    const limiter = new SlidingWindowRateLimiter({ limit: 1, windowMs: 10_000, now: () => now });
    expect(limiter.check("a").allowed).toBe(true);
    expect(limiter.check("a").allowed).toBe(false);
    expect(limiter.check("b").allowed).toBe(true);
    limiter.reset();
    expect(limiter.check("a").allowed).toBe(true);
  });

  it("computes the wait until the oldest hit expires, in whole seconds", () => {
    let now = 0;
    const limiter = new SlidingWindowRateLimiter({ limit: 1, windowMs: 5_000, now: () => now });
    limiter.check("a");
    now = 1_500;
    const blocked = limiter.check("a");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(4); // 3500ms left → ceil 4
    now = 4_999;
    expect(limiter.check("a").retryAfterSeconds).toBe(1);
    now = 5_000;
    expect(limiter.check("a").allowed).toBe(true);
  });

  it("derives the client key from proxy headers", () => {
    expect(getClientKey(new Headers({ "x-forwarded-for": "1.2.3.4, 10.0.0.1" }))).toBe("1.2.3.4");
    expect(getClientKey(new Headers({ "x-real-ip": "5.6.7.8" }))).toBe("5.6.7.8");
    expect(getClientKey(new Headers({ "x-forwarded-for": "  ", "x-real-ip": "5.6.7.8" }))).toBe("5.6.7.8");
    expect(getClientKey(new Headers())).toBe("anonymous");
  });
});

describe("server-only wiring", () => {
  const srcDir = fileURLToPath(new URL("../src", import.meta.url));

  it("keeps the Anthropic SDK and API key out of client components", () => {
    const candidateFiles = [
      path.join(srcDir, "components", "MathViz.tsx"),
      path.join(srcDir, "components", "FunctionPanel.tsx"),
      path.join(srcDir, "lib", "interpret.ts"),
      path.join(srcDir, "lib", "analysis.ts"),
      path.join(srcDir, "app", "page.tsx"),
    ];
    for (const file of candidateFiles) {
      const source = readFileSync(file, "utf8");
      expect(source).not.toContain("@anthropic-ai/sdk");
      expect(source).not.toContain("ANTHROPIC_API_KEY");
    }
  });

  it("uses the requested model with structured outputs in the server client", () => {
    const source = readFileSync(path.join(srcDir, "lib", "server", "claude.ts"), "utf8");
    expect(source).toContain('CLAUDE_MODEL = "claude-sonnet-5-6"');
    expect(source).toContain("output_config");
    expect(source).toContain('type: "json_schema"');
  });
});
