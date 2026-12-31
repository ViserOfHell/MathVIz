import { SlidingWindowRateLimiter } from "@/lib/rate-limit";
import { createClaudeModel } from "@/lib/server/claude";
import { handleInterpretRequest, RATE_LIMIT } from "@/lib/server/handler";
import type { StructuredModel } from "@/lib/server/model";
import { createOllamaModel, DEFAULT_OLLAMA_BASE_URL } from "@/lib/server/ollama";

/**
 * POST /api/interpret
 *
 * Accepts `{ "prompt": string }`, calls the configured LLM twice
 * (interpretation, then explanation grounded in MathViz's own computed
 * analysis) and returns the plotting plan plus the explanation.
 * Server-only: ANTHROPIC_API_KEY / OLLAMA_* are read here and never sent
 * to the browser.
 */

export const maxDuration = 60;

const rateLimiter = new SlidingWindowRateLimiter(RATE_LIMIT);

let cachedModel: { key: string; model: StructuredModel } | null = null;

function getModel(): StructuredModel | null {
  const ollamaModel = process.env.OLLAMA_MODEL?.trim();
  if (ollamaModel) {
    const baseUrl = process.env.OLLAMA_BASE_URL?.trim() || DEFAULT_OLLAMA_BASE_URL;
    const key = `ollama:${baseUrl}:${ollamaModel}`;
    if (cachedModel && cachedModel.key === key) return cachedModel.model;
    const model = createOllamaModel(ollamaModel, baseUrl);
    cachedModel = { key, model };
    return model;
  }

  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) {
    cachedModel = null;
    return null;
  }
  const key = `claude:${apiKey}`;
  if (cachedModel && cachedModel.key === key) return cachedModel.model;
  const model = createClaudeModel(apiKey);
  cachedModel = { key, model };
  return model;
}

export async function POST(request: Request): Promise<Response> {
  return handleInterpretRequest(request, { getModel, rateLimiter });
}
