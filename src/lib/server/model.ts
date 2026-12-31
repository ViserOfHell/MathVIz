/**
 * Small provider-agnostic contract between the request pipeline and the
 * language model. Only `claude.ts` talks to the Anthropic SDK; everything
 * else (including tests) uses this interface.
 */

export interface StructuredRequest {
  /** Instructions for the model (trusted, written by MathViz). */
  system: string;
  /** The single user turn (may contain untrusted user text). */
  prompt: string;
  /** JSON Schema enforced by the provider's structured-output mode. */
  schema: Record<string, unknown>;
  maxTokens: number;
  signal?: AbortSignal;
}

export interface StructuredModel {
  /** Returns the parsed JSON value produced by the model. */
  generateJson(request: StructuredRequest): Promise<unknown>;
}

export type ModelErrorKind =
  | "timeout"
  | "rate_limit"
  | "auth"
  | "unavailable"
  | "refusal"
  | "invalid_output"
  | "invalid_plan";

export interface ModelErrorOptions {
  /** Seconds the caller should wait before retrying (from upstream headers). */
  retryAfterSeconds?: number;
  /** Message that is safe to show to the end user. */
  userMessage?: string;
}

/**
 * A failure that happened while asking the model or validating what it
 * returned. `message` is for server logs; `userMessage` (when present) is
 * written by MathViz code, never by the model, and is safe to display.
 */
export class ModelError extends Error {
  readonly kind: ModelErrorKind;
  readonly retryAfterSeconds?: number;
  readonly userMessage?: string;

  constructor(kind: ModelErrorKind, message: string, options: ModelErrorOptions = {}) {
    super(message);
    this.name = "ModelError";
    this.kind = kind;
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.userMessage = options.userMessage;
  }
}
