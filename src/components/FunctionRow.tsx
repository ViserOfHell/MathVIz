"use client";

import { useEffect, useId, useRef } from "react";
import { withAlpha } from "@/lib/colors";
import type { ParseResult } from "@/lib/expression";
import { AlertIcon, CloseIcon } from "./Icons";
import { Katex } from "./Katex";

interface FunctionRowProps {
  index: number;
  color: string;
  expression: string;
  result: ParseResult;
  canRemove: boolean;
  autoFocus?: boolean;
  onChange: (value: string) => void;
  onRemove: () => void;
  onEnter: () => void;
}

export function FunctionRow({
  index,
  color,
  expression,
  result,
  canRemove,
  autoFocus = false,
  onChange,
  onRemove,
  onEnter,
}: FunctionRowProps) {
  const inputId = useId();
  const errorId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  const isError = result.status === "error";

  return (
    <li
      className={`rounded-xl border p-3 transition-colors ${
        isError
          ? "border-danger/45 bg-danger-soft/50"
          : "border-line bg-panel-2/70 focus-within:border-accent/55 focus-within:bg-panel"
      }`}
    >
      <div className="flex items-center gap-2.5">
        <span
          aria-hidden="true"
          className="h-2.5 w-2.5 shrink-0 rounded-full"
          style={{
            backgroundColor: color,
            boxShadow: `0 0 0 4px ${withAlpha(color, 0.16)}`,
          }}
        />
        <label htmlFor={inputId} className="sr-only">
          Function {index + 1} of x
        </label>
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          value={expression}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              onEnter();
            }
          }}
          placeholder="e.g. x^2 - 4x + 3"
          className="min-w-0 flex-1 bg-transparent font-mono text-sm text-ink outline-none placeholder:text-muted/55"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-invalid={isError}
          aria-describedby={isError ? errorId : undefined}
        />
        <button
          type="button"
          onClick={onRemove}
          disabled={!canRemove}
          aria-label={`Remove function ${index + 1}`}
          title={canRemove ? "Remove function" : "Keep at least one function"}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-danger-soft hover:text-danger focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-muted"
        >
          <CloseIcon className="h-4 w-4" />
        </button>
      </div>

      {result.status === "ok" && (
        <div
          className="math-scroll mt-2.5 overflow-x-auto rounded-lg border px-3 py-2 text-[0.95rem] leading-relaxed text-ink"
          style={{
            borderColor: withAlpha(color, 0.28),
            backgroundColor: withAlpha(color, 0.06),
          }}
        >
          <Katex latex={`f_{${index + 1}}(x) = ${result.latex}`} />
        </div>
      )}

      {result.status === "error" && (
        <p
          id={errorId}
          role="alert"
          className="mt-2 flex items-start gap-1.5 text-xs leading-relaxed text-danger"
        >
          <AlertIcon className="mt-px h-3.5 w-3.5 shrink-0" />
          <span>{result.message}</span>
        </p>
      )}
    </li>
  );
}
