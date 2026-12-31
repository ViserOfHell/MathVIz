"use client";

import type { ReactNode } from "react";
import type { AnalysisFunction, AnalysisIntersection } from "@/lib/analysis";
import { CURVE_COLORS } from "@/lib/colors";
import { formatPoint } from "@/lib/format";
import { htmlLang, type InterpretSuccess } from "@/lib/interpret";
import { Katex } from "./Katex";
import { CloseIcon, SparkleIcon } from "./Icons";

interface AnswerPanelProps {
  result: InterpretSuccess;
  /** Hides the explanation and graph markers, keeping the functions and window. */
  onDismiss: () => void;
}

function colorFor(index: number): string {
  return CURVE_COLORS[index % CURVE_COLORS.length];
}

function PointChip({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-md border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-ink">
      {children}
    </span>
  );
}

function FunctionAnalysis({ fn, index }: { fn: AnalysisFunction; index: number }) {
  return (
    <div className="rounded-xl border border-line/70 bg-panel-2/60 px-3.5 py-3">
      <div className="flex min-w-0 items-center gap-2">
        <span
          aria-hidden="true"
          className="h-2.5 w-2.5 shrink-0 rounded-full"
          style={{ backgroundColor: colorFor(index) }}
        />
        <span className="math-scroll max-w-full overflow-x-auto text-sm text-ink">
          <Katex latex={`f_{${index + 1}}(x) = ${fn.latex}`} />
        </span>
      </div>

      <dl className="mt-3 grid gap-x-3 gap-y-2 text-xs sm:grid-cols-[5.5rem_minmax(0,1fr)]">
        <dt className="font-medium text-muted sm:pt-1">Derivative</dt>
        <dd className="min-w-0 text-ink">
          {fn.derivative ? (
            <span className="math-scroll inline-block max-w-full overflow-x-auto py-0.5 align-middle">
              <Katex latex={`f_{${index + 1}}'(x) = ${fn.derivative.latex}`} />
            </span>
          ) : (
            <span className="inline-block py-0.5 text-muted">estimated numerically</span>
          )}
        </dd>

        <dt className="font-medium text-muted sm:pt-1">Roots</dt>
        <dd className="flex flex-wrap gap-1.5">
          {fn.roots.length === 0 ? (
            <span className="inline-block py-0.5 text-muted">No roots in this window</span>
          ) : (
            fn.roots.map((root, rootIndex) => (
              <PointChip key={rootIndex}>{formatPoint(root.x, root.y, 4)}</PointChip>
            ))
          )}
        </dd>

        <dt className="font-medium text-muted sm:pt-1">Extrema</dt>
        <dd className="flex flex-wrap gap-1.5">
          {fn.extrema.length === 0 ? (
            <span className="inline-block py-0.5 text-muted">No local extrema in this window</span>
          ) : (
            fn.extrema.map((point, pointIndex) => (
              <PointChip key={pointIndex}>
                {point.kind === "minimum" ? "min" : "max"} {formatPoint(point.x, point.y, 4)}
              </PointChip>
            ))
          )}
        </dd>
      </dl>
    </div>
  );
}

function IntersectionsBlock({ intersections }: { intersections: AnalysisIntersection[] }) {
  return (
    <div className="rounded-xl border border-line/70 bg-panel-2/60 px-3.5 py-3">
      <h4 className="text-xs font-semibold text-ink">Intersections</h4>
      {intersections.length === 0 ? (
        <p className="mt-1.5 text-xs text-muted">The curves don&apos;t meet in this window.</p>
      ) : (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {intersections.map((point, index) => (
            <li
              key={index}
              className="inline-flex items-center gap-1.5 rounded-md border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-ink"
            >
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: colorFor(point.a) }}
              />
              <span>
                f{point.a + 1} ∩ f{point.b + 1} = {formatPoint(point.x, point.y, 4)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Shows the assistant's explanation next to the values MathViz computed.
 * The numbers shown here are the same objects used for the graph markers and
 * fed to the explanation step — never parsed back out of the model's prose.
 */
export function AnswerPanel({ result, onDismiss }: AnswerPanelProps) {
  const { analysis, focus, language, explanation } = result;
  return (
    <section
      aria-labelledby="answer-heading"
      className="min-w-0 rounded-2xl border border-line bg-panel shadow-[var(--shadow-card)]"
    >
      <header className="flex flex-wrap items-start justify-between gap-2 border-b border-line/70 px-4 py-3.5 sm:px-5">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
            <SparkleIcon className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 id="answer-heading" className="text-sm font-semibold tracking-tight text-ink">
              Explanation
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Written from values computed by MathViz over x ∈ [
              {formatPoint(analysis.domain.min, analysis.domain.max, 2).slice(1, -1)}]
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          title="Hide the explanation and graph markers"
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-line bg-panel-2 px-2 py-1 text-xs font-medium text-muted transition-colors hover:border-accent/50 hover:bg-accent-soft hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <CloseIcon className="h-3 w-3" />
          Dismiss
        </button>
      </header>

      <div className="space-y-5 px-4 py-4 sm:px-5">
        <p
          lang={htmlLang(language)}
          dir="auto"
          className="whitespace-pre-line break-words text-[15px] leading-relaxed text-ink"
        >
          {explanation}
        </p>

        {focus.length > 0 && (
          <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
            <span>Focus:</span>
            {focus.map((item) => (
              <span
                key={item}
                className="rounded-md border border-line bg-panel-2 px-1.5 py-0.5 font-medium text-ink/75"
              >
                {item}
              </span>
            ))}
          </p>
        )}

        <div>
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            Computed by MathViz
          </h3>
          <div className="mt-2.5 space-y-3">
            {analysis.functions.map((fn, index) => (
              <FunctionAnalysis key={`${index}-${fn.expression}`} fn={fn} index={index} />
            ))}
            {analysis.functions.length > 1 && (
              <IntersectionsBlock intersections={analysis.intersections} />
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
