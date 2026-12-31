import {
  ModelError,
  type StructuredModel,
  type StructuredRequest,
} from "./model";

export const DEFAULT_OLLAMA_BASE_URL = "http://localhost:11434";
const REQUEST_TIMEOUT_MS = 60_000;

interface OllamaChatResponse {
  message?: {
    content?: string;
  };
  error?: string;
}

/**
 * Creates a `StructuredModel` backed by a local Ollama server's `/api/chat`
 * endpoint using JSON Schema structured outputs (`format: request.schema`).
 */
export function createOllamaModel(
  modelName: string,
  baseUrl: string = DEFAULT_OLLAMA_BASE_URL,
): StructuredModel {
  const endpoint = `${baseUrl.replace(/\/+$/, "")}/api/chat`;

  return {
    async generateJson(request: StructuredRequest): Promise<unknown> {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

      const onAbort = () => controller.abort();
      request.signal?.addEventListener("abort", onAbort, { once: true });

      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            model: modelName,
            stream: false,
            think: false,
            format: request.schema,
            options: {
              num_predict: request.maxTokens,
              temperature: 0.2,
            },
            messages: [
              { role: "system", content: request.system },
              { role: "user", content: request.prompt },
            ],
          }),
        });

        if (!response.ok) {
          const text = await response.text().catch(() => "");
          throw new ModelError(
            "unavailable",
            `Ollama request failed (${response.status}): ${text || response.statusText}`,
          );
        }

        const data = (await response.json()) as OllamaChatResponse;
        if (data.error) {
          throw new ModelError("unavailable", `Ollama error: ${data.error}`);
        }

        const content = data.message?.content?.trim();
        if (!content) {
          throw new ModelError("invalid_output", "Ollama returned an empty response.");
        }

        try {
          return JSON.parse(content);
        } catch (err) {
          throw new ModelError(
            "invalid_output",
            `Ollama returned invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      } catch (error) {
        if (error instanceof ModelError) throw error;
        if (controller.signal.aborted) {
          throw new ModelError("timeout", "Ollama request timed out or was aborted.");
        }
        const detail = error instanceof Error ? error.message : String(error);
        throw new ModelError("unavailable", `Could not reach Ollama at ${endpoint}: ${detail}`);
      } finally {
        clearTimeout(timeoutId);
        request.signal?.removeEventListener("abort", onAbort);
      }
    },
  };
}
