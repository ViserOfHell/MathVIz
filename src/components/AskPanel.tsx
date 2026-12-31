"use client";

import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { MAX_PROMPT_LENGTH } from "@/lib/interpret";
import { AlertIcon, SendIcon, SparkleIcon, SpinnerIcon } from "./Icons";

/** Example requests, including one in Armenian to show multilingual input. */
export const ASK_EXAMPLES = [
  "show x squared minus 4x plus 3 and its roots",
  "where do sin(x) and cos(x) intersect?",
  "graph the derivative of x^3 - 3x",
  "գծիր x^2 - 4 ֆունկցիան և նրա արմատները",
] as const;

interface AskPanelProps {
  loading: boolean;
  error: string | null;
  onSubmit: (prompt: string) => void;
  onDismissError: () => void;
}

/**
 * Natural-language request card. The textarea owns the draft prompt; the
 * parent owns the loading/error state and the actual request.
 */
export function AskPanel({ loading, error, onSubmit, onDismissError }: AskPanelProps) {
  const [prompt, setPrompt] = useState("");
  const lastSubmittedRef = useRef("");
  const trimmed = prompt.trim();
  const remaining = MAX_PROMPT_LENGTH - prompt.length;

  const submit = (value: string) => {
    const text = value.trim();
    if (loading || !text || text.length > MAX_PROMPT_LENGTH) return;
    lastSubmittedRef.current = text;
    onSubmit(text);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submit(prompt);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit(prompt);
    }
  };

  const handleExample = (example: string) => {
    if (loading) return;
    setPrompt(example);
    submit(example);
  };

  const handleRetry = () => {
    submit(lastSubmittedRef.current || prompt);
  };

  const handleDismiss = () => {
    if (!loading) onDismissError();
  };

  return (
    <section
      aria-labelledby="ask-heading"
      aria-busy={loading}
      className="min-w-0 rounded-2xl border border-line bg-panel shadow-[var(--shadow-card)]"
    >
      <header className="flex items-start gap-2.5 border-b border-line/70 px-4 py-3.5 sm:px-5">
        <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
          <SparkleIcon className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <h2 id="ask-heading" className="text-sm font-semibold tracking-tight text-ink">
            Ask MathViz
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            Describe a function or question in plain language
          </p>
        </div>
      </header>

      <form onSubmit={handleSubmit} className="space-y-3 px-4 py-4 sm:px-5">
        <div>
          <label htmlFor="ask-prompt" className="sr-only">
            Describe what to plot or analyze
          </label>
          <textarea
            id="ask-prompt"
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            onKeyDown={handleKeyDown}
            rows={3}
            maxLength={MAX_PROMPT_LENGTH}
            disabled={loading}
            aria-describedby="ask-hint ask-privacy"
            placeholder="e.g. show x squared minus 4x plus 3 and its roots"
            className="block w-full resize-y rounded-xl border border-line bg-panel-2 px-3 py-2.5 text-sm leading-relaxed text-ink shadow-inner outline-none transition-colors placeholder:text-muted/70 focus:border-accent focus:bg-panel focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-wait disabled:opacity-60"
          />
          <div className="mt-1.5 flex items-center justify-between gap-3">
            <p id="ask-hint" className="text-[11px] text-muted">
              Enter to send · Shift+Enter for a new line
            </p>
            <span
              className={`shrink-0 font-mono text-[11px] tabular-nums ${
                remaining <= 20 ? "text-danger" : "text-muted"
              }`}
            >
              {prompt.length}/{MAX_PROMPT_LENGTH}
            </span>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2.5 text-xs text-danger"
          >
            <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="break-words leading-relaxed">{error}</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                <button
                  type="button"
                  onClick={handleRetry}
                  disabled={loading}
                  className="rounded font-medium underline underline-offset-2 hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger disabled:opacity-50"
                >
                  Try again
                </button>
                <button
                  type="button"
                  onClick={handleDismiss}
                  disabled={loading}
                  className="rounded text-danger/80 hover:text-danger focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger disabled:opacity-50"
                >
                  Dismiss
                </button>
              </div>
            </div>
          </div>
        )}

        <button
          type="submit"
          disabled={loading || trimmed.length === 0}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent-strong px-3 py-2.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-accent-strong/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-55"
        >
          {loading ? (
            <>
              <SpinnerIcon className="h-4 w-4 animate-spin" />
              Thinking…
            </>
          ) : (
            <>
              <SendIcon className="h-4 w-4" />
              Interpret &amp; plot
            </>
          )}
        </button>

        <div>
          <p className="text-xs font-medium text-muted">Try an example</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {ASK_EXAMPLES.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => handleExample(example)}
                disabled={loading}
                className="rounded-lg border border-line bg-panel-2 px-2.5 py-1 text-left text-xs text-ink/80 transition-colors hover:border-accent/50 hover:bg-accent-soft hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40"
              >
                {example}
              </button>
            ))}
          </div>
        </div>

        <p id="ask-privacy" className="text-[11px] leading-relaxed text-muted">
          Your request is sent to Claude on the server. Roots, extrema, intersections and
          derivatives are computed by MathViz, not the model.
        </p>
      </form>
    </section>
  );
}
