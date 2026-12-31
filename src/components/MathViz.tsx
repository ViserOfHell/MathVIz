"use client";

import dynamic from "next/dynamic";
import { useCallback, useMemo, useRef, useState } from "react";
import { CURVE_COLORS, MAX_FUNCTIONS } from "@/lib/colors";
import { parseExpression } from "@/lib/expression";
import {
  isInterpretSuccess,
  readApiErrorMessage,
  type InterpretSuccess,
  type XRange,
} from "@/lib/interpret";
import { buildPlotMarkers, describeMarkers } from "@/lib/markers";
import { AnswerPanel } from "./AnswerPanel";
import { AskPanel } from "./AskPanel";
import { FunctionPanel, type FunctionRowModel } from "./FunctionPanel";
import { CurveIcon, ResetIcon } from "./Icons";
import { Katex } from "./Katex";
import { ThemeToggle } from "./ThemeToggle";
import type { PlotSeries } from "./Graph";

// function-plot touches the DOM, so it is loaded in the browser only.
const Graph = dynamic(() => import("./Graph").then((mod) => mod.Graph), {
  ssr: false,
  loading: () => (
    <div
      className="h-[420px] w-full animate-pulse rounded-xl border border-line bg-panel-2"
      aria-label="Loading graph"
    />
  ),
});

interface FunctionEntry {
  id: string;
  expression: string;
}

interface DerivedRow extends FunctionRowModel {
  index: number;
}

type AiStatus = "idle" | "loading" | "error";

const EXAMPLES = ["sin(x)", "x^3 - 3x", "1 / x", "sqrt(x)", "e^x", "|x|"] as const;

const DEFAULT_XRANGE: XRange = { min: -10, max: 10 };

const INITIAL_FUNCTIONS: FunctionEntry[] = [
  { id: "fn-1", expression: "x^2 - 4x + 3" },
  { id: "fn-2", expression: "sin(x)" },
];

export function MathViz() {
  const [entries, setEntries] = useState<FunctionEntry[]>(INITIAL_FUNCTIONS);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const [xRange, setXRange] = useState<XRange>(DEFAULT_XRANGE);
  const [aiResult, setAiResult] = useState<InterpretSuccess | null>(null);
  const [aiStatus, setAiStatus] = useState<AiStatus>("idle");
  const [aiError, setAiError] = useState<string | null>(null);
  const nextIdRef = useRef(INITIAL_FUNCTIONS.length + 1);
  const aiRequestRef = useRef(0);
  const aiControllerRef = useRef<AbortController | null>(null);

  const rows: DerivedRow[] = useMemo(
    () =>
      entries.map((entry, index) => ({
        id: entry.id,
        expression: entry.expression,
        color: CURVE_COLORS[index % CURVE_COLORS.length],
        result: parseExpression(entry.expression),
        index,
      })),
    [entries],
  );

  const baseSeries: PlotSeries[] = useMemo(
    () =>
      rows.flatMap((row) =>
        row.result.status === "ok"
          ? [
              {
                id: row.id,
                color: row.color,
                evaluate: row.result.evaluate,
                normalized: row.result.normalized,
                legendLatex: `f_{${row.index + 1}}(x) = ${row.result.latex}`,
              },
            ]
          : [],
      ),
    [rows],
  );

  // When the request asks about a derivative, overlay dashed derivative
  // curves built from MathViz's own derivative (closed form when possible,
  // central difference otherwise).
  const derivativeSeries: PlotSeries[] = useMemo(() => {
    if (!aiResult || !aiResult.focus.includes("derivative")) return [];
    const result: PlotSeries[] = [];

    aiResult.analysis.functions.forEach((fn, index) => {
      const row = rows[index];
      if (!row) return;
      const parsedRow = row.result;
      if (parsedRow.status !== "ok") return;

      let evaluate: ((x: number) => number) | null = null;
      let latex = "";

      if (fn.derivative) {
        const parsedDerivative = parseExpression(fn.derivative.expression);
        if (parsedDerivative.status === "ok") {
          evaluate = parsedDerivative.evaluate;
          latex = `f_{${index + 1}}'(x) = ${parsedDerivative.latex}`;
        }
      }

      if (!evaluate) {
        const f = parsedRow.evaluate;
        evaluate = (x: number) => {
          const h = 1e-6 * Math.max(1, Math.abs(x));
          const plus = f(x + h);
          const minus = f(x - h);
          return Number.isFinite(plus) && Number.isFinite(minus)
            ? (plus - minus) / (2 * h)
            : Number.NaN;
        };
        latex = `f_{${index + 1}}'(x) \\approx \\frac{d}{dx}\\left(${parsedRow.latex}\\right)`;
      }

      result.push({
        id: `ai-derivative-${index}`,
        color: row.color,
        evaluate,
        normalized: `derivative:${fn.derivative?.expression ?? row.expression}`,
        legendLatex: latex,
        dashed: true,
      });
    });

    return result;
  }, [aiResult, rows]);

  const series: PlotSeries[] = useMemo(
    () => [...baseSeries, ...derivativeSeries],
    [baseSeries, derivativeSeries],
  );

  const markers = useMemo(
    () => (aiResult ? buildPlotMarkers(aiResult.analysis, aiResult.focus) : []),
    [aiResult],
  );

  const seriesKey = useMemo(() => {
    const curves = series
      .map(
        (item) =>
          `${item.id}|${item.color}|${item.normalized}|${item.dashed ? "dashed" : "solid"}|${item.legendLatex}`,
      )
      .join(";");
    const points = markers
      .map(
        (marker) =>
          `${marker.id}|${marker.kind}|${marker.x}|${marker.y}|${marker.color}|${marker.showLabel ? marker.label : ""}`,
      )
      .join(";");
    return `${curves}::${points}`;
  }, [series, markers]);

  const xDomain = useMemo<[number, number]>(
    () => [xRange.min, xRange.max],
    [xRange],
  );

  /** Drops the AI explanation/markers and cancels any in-flight request. */
  const clearAi = useCallback(() => {
    const controller = aiControllerRef.current;
    if (controller) {
      aiRequestRef.current += 1;
      aiControllerRef.current = null;
      controller.abort();
    }
    setAiResult(null);
    setAiError(null);
    setAiStatus((prev) => (prev === "idle" ? prev : "idle"));
  }, []);

  const handleChange = useCallback(
    (id: string, value: string) => {
      clearAi();
      setEntries((prev) =>
        prev.map((entry) => (entry.id === id ? { ...entry, expression: value } : entry)),
      );
    },
    [clearAi],
  );

  const handleAdd = useCallback(() => {
    clearAi();
    if (entries.length >= MAX_FUNCTIONS) return;
    const id = `fn-${nextIdRef.current++}`;
    setEntries((prev) =>
      prev.length >= MAX_FUNCTIONS ? prev : [...prev, { id, expression: "" }],
    );
    setFocusId(id);
  }, [clearAi, entries.length]);

  const handleRemove = useCallback(
    (id: string) => {
      clearAi();
      setEntries((prev) => (prev.length <= 1 ? prev : prev.filter((entry) => entry.id !== id)));
      setFocusId((prev) => (prev === id ? null : prev));
    },
    [clearAi],
  );

  const handleExample = (expression: string) => {
    clearAi();
    const emptyRow = entries.find((entry) => entry.expression.trim() === "");
    if (emptyRow) {
      setEntries((prev) =>
        prev.map((entry) =>
          entry.id === emptyRow.id ? { ...entry, expression } : entry,
        ),
      );
      setFocusId(emptyRow.id);
      return;
    }
    if (entries.length >= MAX_FUNCTIONS) return;
    const id = `fn-${nextIdRef.current++}`;
    setEntries((prev) =>
      prev.length >= MAX_FUNCTIONS ? prev : [...prev, { id, expression }],
    );
    setFocusId(id);
  };

  const dismissAiResult = useCallback(() => {
    setAiResult(null);
  }, []);

  const dismissAiError = useCallback(() => {
    setAiError(null);
    setAiStatus((prev) => (prev === "error" ? "idle" : prev));
  }, []);

  const handleAsk = useCallback(async (prompt: string) => {
    // A new question supersedes any previous one.
    aiControllerRef.current?.abort();
    const requestId = aiRequestRef.current + 1;
    aiRequestRef.current = requestId;
    const controller = new AbortController();
    aiControllerRef.current = controller;

    setAiResult(null);
    setAiError(null);
    setAiStatus("loading");

    try {
      const response = await fetch("/api/interpret", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt }),
        signal: controller.signal,
      });

      let payload: unknown = null;
      try {
        payload = (await response.json()) as unknown;
      } catch {
        payload = null;
      }
      if (aiRequestRef.current !== requestId) return;

      if (!response.ok) {
        setAiError(
          readApiErrorMessage(payload) ??
            "The assistant couldn't answer that request. Please try again.",
        );
        setAiStatus("error");
        return;
      }

      if (!isInterpretSuccess(payload)) {
        setAiError("The assistant sent back an unexpected response. Please try again.");
        setAiStatus("error");
        return;
      }

      const result = payload;
      setEntries(
        result.functions.map((expression, index) => ({
          id: `ai-${requestId}-${index}`,
          expression,
        })),
      );
      setXRange(result.xRange);
      setAiResult(result);
      setAiError(null);
      setAiStatus("idle");
      setFocusId(null);
      // Remount the graph so it picks up the new x-window at its reset view.
      setResetKey((key) => key + 1);
    } catch {
      if (aiRequestRef.current !== requestId || controller.signal.aborted) return;
      setAiError("Couldn't reach the server. Check your connection and try again.");
      setAiStatus("error");
    } finally {
      if (aiRequestRef.current === requestId && aiControllerRef.current === controller) {
        aiControllerRef.current = null;
      }
    }
  }, []);

  const canAdd = entries.length < MAX_FUNCTIONS;
  const hasEmptyRow = rows.some((row) => row.expression.trim() === "");
  const canAddExample = hasEmptyRow || canAdd;
  const markerSummary = markers.length > 0 ? describeMarkers(markers) : "";

  return (
    <div className="mathviz-app flex min-h-dvh flex-col">
      <header className="sticky top-0 z-20 border-b border-line/70 bg-canvas/80 backdrop-blur supports-[backdrop-filter]:bg-canvas/70">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-accent-strong text-white shadow-sm">
              <CurveIcon className="h-5 w-5" />
            </span>
            <div className="leading-tight">
              <h1 className="text-[15px] font-semibold tracking-tight text-ink">MathViz</h1>
              <p className="text-xs text-muted">Interactive function plotter</p>
            </div>
          </div>
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-10 pt-5 sm:px-6 sm:pt-7">
        {/* Explicit single-column track: an implicit `auto` column would let wide
            content (inputs, formulas) push the cards past narrow viewports. */}
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(320px,370px)_minmax(0,1fr)] lg:gap-6">
          <div className="min-w-0 space-y-5 lg:space-y-6">
            <AskPanel
              loading={aiStatus === "loading"}
              error={aiError}
              onSubmit={handleAsk}
              onDismissError={dismissAiError}
            />
            <FunctionPanel
              rows={rows}
              focusId={focusId}
              canAdd={canAdd}
              canAddExample={canAddExample}
              maxFunctions={MAX_FUNCTIONS}
              examples={EXAMPLES}
              onAdd={handleAdd}
              onChange={handleChange}
              onRemove={handleRemove}
              onExample={handleExample}
            />
          </div>

          <div className="min-w-0 space-y-5 lg:space-y-6">
            <section
              aria-labelledby="graph-heading"
              className="min-w-0 overflow-hidden rounded-2xl border border-line bg-panel shadow-[var(--shadow-card)]"
            >
              <header className="flex flex-wrap items-center justify-between gap-3 px-4 pb-3 pt-4 sm:px-5">
                <div>
                  <h2 id="graph-heading" className="text-sm font-semibold tracking-tight text-ink">
                    Graph
                  </h2>
                  <p className="mt-0.5 text-xs text-muted">
                    Scroll to zoom · drag to pan · hover to inspect
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setResetKey((key) => key + 1)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-panel-2 px-3 py-1.5 text-xs font-medium text-ink/80 shadow-sm transition-colors hover:border-accent/50 hover:bg-accent-soft hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <ResetIcon className="h-3.5 w-3.5" />
                  Reset view
                </button>
              </header>

              {series.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 pb-3 sm:px-5">
                  {series.map((item) => (
                    <span
                      key={item.id}
                      className="inline-flex max-w-full min-w-0 items-center gap-2 text-sm text-ink"
                    >
                      {item.dashed ? (
                        <span
                          aria-hidden="true"
                          className="h-0 w-5 shrink-0 border-t-2 border-dashed"
                          style={{ borderColor: item.color }}
                        />
                      ) : (
                        <span
                          aria-hidden="true"
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: item.color }}
                        />
                      )}
                      <span className="math-scroll max-w-full overflow-x-auto">
                        <Katex latex={item.legendLatex} />
                      </span>
                    </span>
                  ))}
                </div>
              )}

              {markers.length > 0 && (
                <p className="px-4 pb-3 text-[11px] text-muted sm:px-5">
                  Marked on the graph: {markerSummary}
                </p>
              )}

              <div className="px-3 pb-3 sm:px-4 sm:pb-4">
                <Graph
                  key={resetKey}
                  series={series}
                  markers={markers}
                  seriesKey={seriesKey}
                  xDomain={xDomain}
                />
              </div>
            </section>

            {aiResult && <AnswerPanel result={aiResult} onDismiss={dismissAiResult} />}
          </div>
        </div>

        <p className="mt-8 text-center text-xs text-muted">
          Expressions are parsed safely with mathjs and never evaluated as JavaScript. In AI
          answers, roots, extrema, intersections and derivatives are computed by MathViz.
        </p>
      </main>
    </div>
  );
}
