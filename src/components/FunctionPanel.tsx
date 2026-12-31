"use client";

import type { ParseResult } from "@/lib/expression";
import { FunctionRow } from "./FunctionRow";
import { PlusIcon, SparkleIcon } from "./Icons";

export interface FunctionRowModel {
  id: string;
  expression: string;
  color: string;
  result: ParseResult;
}

interface FunctionPanelProps {
  rows: FunctionRowModel[];
  focusId: string | null;
  canAdd: boolean;
  canAddExample: boolean;
  maxFunctions: number;
  examples: readonly string[];
  onAdd: () => void;
  onChange: (id: string, value: string) => void;
  onRemove: (id: string) => void;
  onExample: (expression: string) => void;
}

export function FunctionPanel({
  rows,
  focusId,
  canAdd,
  canAddExample,
  maxFunctions,
  examples,
  onAdd,
  onChange,
  onRemove,
  onExample,
}: FunctionPanelProps) {
  return (
    <section
      aria-labelledby="functions-heading"
      className="min-w-0 rounded-2xl border border-line bg-panel shadow-[var(--shadow-card)]"
    >
      <header className="flex items-center justify-between gap-3 border-b border-line/70 px-4 py-3.5 sm:px-5">
        <div>
          <h2 id="functions-heading" className="text-sm font-semibold tracking-tight text-ink">
            Functions
          </h2>
          <p className="mt-0.5 text-xs text-muted">One or more functions of x</p>
        </div>
        <span
          className="rounded-full border border-line bg-panel-2 px-2.5 py-1 font-mono text-[11px] tabular-nums text-muted"
          title="Functions being edited"
        >
          {rows.length}/{maxFunctions}
        </span>
      </header>

      <div className="space-y-4 px-4 py-4 sm:px-5">
        <ol className="space-y-3">
          {rows.map((row, index) => (
            <FunctionRow
              key={row.id}
              index={index}
              color={row.color}
              expression={row.expression}
              result={row.result}
              canRemove={rows.length > 1}
              autoFocus={focusId === row.id}
              onChange={(value) => onChange(row.id, value)}
              onRemove={() => onRemove(row.id)}
              onEnter={onAdd}
            />
          ))}
        </ol>

        <button
          type="button"
          onClick={onAdd}
          disabled={!canAdd}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-line px-3 py-2.5 text-sm font-medium text-muted transition-colors hover:border-accent/60 hover:bg-accent-soft hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-line disabled:hover:bg-transparent disabled:hover:text-muted"
        >
          <PlusIcon className="h-4 w-4" />
          {canAdd ? "Add function" : `Limit reached (${maxFunctions} functions)`}
        </button>

        <div>
          <p className="flex items-center gap-1.5 text-xs font-medium text-muted">
            <SparkleIcon className="h-3.5 w-3.5" />
            Try an example
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {examples.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => onExample(example)}
                disabled={!canAddExample}
                className="rounded-lg border border-line bg-panel-2 px-2.5 py-1 font-mono text-xs text-ink/80 transition-colors hover:border-accent/50 hover:bg-accent-soft hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40"
              >
                {example}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-line/70 bg-panel-2/60 px-3 py-2.5 text-[11px] leading-relaxed text-muted">
          Use <code className="font-mono text-ink/80">x</code> as the variable —
          implicit multiplication like <code className="font-mono text-ink/80">4x</code> or{" "}
          <code className="font-mono text-ink/80">2(x+1)</code> works. Constants:{" "}
          <code className="font-mono text-ink/80">pi</code>,{" "}
          <code className="font-mono text-ink/80">e</code>. Functions:{" "}
          <code className="font-mono text-ink/80">sin</code>,{" "}
          <code className="font-mono text-ink/80">cos</code>,{" "}
          <code className="font-mono text-ink/80">tan</code>,{" "}
          <code className="font-mono text-ink/80">log</code> /{" "}
          <code className="font-mono text-ink/80">ln</code> (natural log),{" "}
          <code className="font-mono text-ink/80">log10</code>,{" "}
          <code className="font-mono text-ink/80">log2</code>,{" "}
          <code className="font-mono text-ink/80">sqrt</code>,{" "}
          <code className="font-mono text-ink/80">abs</code>,{" "}
          <code className="font-mono text-ink/80">exp</code>,{" "}
          <code className="font-mono text-ink/80">floor</code>,{" "}
          <code className="font-mono text-ink/80">round</code> and more. A{" "}
          <code className="font-mono text-ink/80">y =</code> prefix is optional.
        </div>
      </div>
    </section>
  );
}
