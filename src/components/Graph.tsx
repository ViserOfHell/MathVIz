"use client";

import { useEffect, useRef, useState } from "react";
import functionPlot, {
  Chart,
  type FunctionPlotDatum,
  type FunctionPlotOptions,
} from "function-plot";
import { withAlpha } from "@/lib/colors";
import { formatNumber } from "@/lib/format";
import type { PlotMarker } from "@/lib/markers";

export interface PlotSeries {
  id: string;
  color: string;
  /** Compiled evaluator from the expression engine (never throws). */
  evaluate: (x: number) => number;
  /** Normalized source, used to detect changes that require a redraw. */
  normalized: string;
  /** KaTeX for the legend entry, e.g. `f_{1}(x) = x^{2}`. */
  legendLatex: string;
  /** Draw as a dashed curve (used for computed derivative curves). */
  dashed?: boolean;
}

interface GraphProps {
  series: PlotSeries[];
  /** Computed feature markers (roots, extrema, intersections) to overlay. */
  markers: PlotMarker[];
  /** Changes only when curves' identity, color, formula or markers change. */
  seriesKey: string;
  /** Initial x-axis window; the chart is rebuilt when this changes. */
  xDomain: [number, number];
}

const MIN_HEIGHT = 300;
const MAX_HEIGHT = 580;
// function-plot's cartesian margins (no title): left 40px, top 20px.
const OVERLAY_OFFSET = { left: 40 + 12, top: 20 + 10 };

function plotHeightFor(width: number): number {
  return Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, Math.round(width * 0.62)));
}

/**
 * Picks a y-axis window that frames the x-window: symmetric around zero for
 * one-sided windows (so negative values stay visible) and matching the
 * x-window when it straddles the origin, as before.
 */
function yDomainFor([xMin, xMax]: [number, number]): [number, number] {
  if (xMin < 0 && xMax > 0) return [xMin, xMax];
  const half = Math.max(Math.abs(xMin), Math.abs(xMax));
  return [-half, half];
}

function toSeriesDatum(series: PlotSeries): FunctionPlotDatum {
  return {
    // function-plot calls this callback for every sample and resamples it on
    // zoom/pan. Passing a function here keeps its string compiler (the only
    // part of the library that uses `new Function`) completely out of play.
    fn: (scope) => series.evaluate(Number(scope.x)),
    color: series.color,
    graphType: "polyline",
    fnType: "linear",
    sampler: "builtIn",
    attr: {
      "stroke-width": series.dashed ? 2 : 2.25,
      "stroke-linejoin": "round",
      "stroke-linecap": "round",
      ...(series.dashed ? { "stroke-dasharray": "7 5", opacity: 0.9 } : {}),
    },
  };
}

/**
 * Markers are drawn from numeric coordinates only: scatter points read
 * `points: [[x, y]]` and labels read `location: [x, y]`. The `fn` callbacks
 * are unique placeholders used solely as d3 datum keys (never evaluated) and
 * every marker also sets `skipTip` so the hover readout ignores them.
 */
function toMarkerDatums(markers: PlotMarker[]): FunctionPlotDatum[] {
  const dots = markers.map<FunctionPlotDatum>((marker) => ({
    fn: () => Number.NaN,
    graphType: "scatter",
    fnType: "points",
    sampler: "builtIn",
    skipTip: true,
    points: [[marker.x, marker.y]],
    color: marker.color,
    attr: {
      class: `mv-marker mv-marker-${marker.kind}`,
      r: marker.kind === "intersection" ? 4.25 : marker.kind === "root" ? 4.75 : 5.25,
      opacity: 1,
      fill: withAlpha(marker.color, marker.kind === "intersection" ? 0.18 : 0.3),
      stroke: marker.color,
      "stroke-width": 2.25,
      ...(marker.kind === "intersection" ? { "stroke-dasharray": "2.5 2" } : {}),
    },
  }));

  const labels = markers
    .filter((marker) => marker.showLabel)
    .map<FunctionPlotDatum>((marker) => ({
      fn: () => Number.NaN,
      graphType: "text",
      location: [marker.x, marker.y],
      text: marker.label,
      color: marker.color,
      skipTip: true,
      attr: {
        class: `mv-marker-label mv-marker-label-${marker.kind}`,
        dx: 9,
        dy: marker.kind === "minimum" ? 17 : -9,
      },
    }));

  return [...dots, ...labels];
}

function toData(series: PlotSeries[], markers: PlotMarker[]): FunctionPlotDatum[] {
  return [...series.map(toSeriesDatum), ...toMarkerDatums(markers)];
}

interface HoverCoordinates {
  x: number;
  y: number;
}

interface PlotSize {
  width: number;
  height: number;
}

/**
 * Interactive function plot backed by function-plot (d3).
 *
 * The chart instance is created once per mount, size and x-domain; editing
 * expressions or markers updates the existing chart in place (keeping the
 * current zoom/pan), while "Reset view" remounts the component via a React key.
 */
export function Graph({ series, markers, seriesKey, xDomain }: GraphProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<Chart | null>(null);
  const optionsRef = useRef<FunctionPlotOptions | null>(null);
  const drawnKeyRef = useRef("");
  const latestRef = useRef({ series, markers, seriesKey });
  const [size, setSize] = useState<PlotSize | null>(null);
  const [hover, setHover] = useState<HoverCoordinates | null>(null);

  // Always hand the newest props to the chart effects.
  useEffect(() => {
    latestRef.current = { series, markers, seriesKey };
  });

  // Track available width; derive a pleasant plot height from it.
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;

    let raf = 0;
    const measure = () => {
      const width = Math.floor(frame.clientWidth);
      if (width <= 0) return;
      const next = { width, height: plotHeightFor(width) };
      setSize((prev) => (prev && prev.width === next.width ? prev : next));
    };

    measure();
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        setHover(null);
        measure();
      });
    });
    observer.observe(frame);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, []);

  // Create a fresh chart on mount and whenever the size or x-window changes.
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !size) return;

    const {
      series: currentSeries,
      markers: currentMarkers,
      seriesKey: currentKey,
    } = latestRef.current;
    host.innerHTML = "";

    const options: FunctionPlotOptions = {
      target: host,
      width: size.width,
      height: size.height,
      grid: true,
      disableZoom: false,
      xAxis: { type: "linear", domain: [xDomain[0], xDomain[1]] },
      yAxis: { type: "linear", domain: yDomainFor(xDomain) },
      data: toData(currentSeries, currentMarkers),
      tip: {
        xLine: true,
        yLine: true,
        renderer: (x: number, y: number) =>
          `(${formatNumber(x, 3)}, ${formatNumber(y, 3)})`,
      },
    };

    const chart = functionPlot(options);
    chartRef.current = chart;
    optionsRef.current = options;
    drawnKeyRef.current = currentKey;

    const handleMove = (coords: HoverCoordinates) => {
      if (Number.isFinite(coords.x) && Number.isFinite(coords.y)) setHover(coords);
    };
    const handleLeave = () => {
      setHover(null);
    };

    chart.on("mousemove", handleMove);
    chart.on("mouseout", handleLeave);

    return () => {
      chart.removeListener("mousemove", handleMove);
      chart.removeListener("mouseout", handleLeave);
      if (options.id) delete Chart.cache[options.id];
      chartRef.current = null;
      optionsRef.current = null;
      drawnKeyRef.current = "";
      host.innerHTML = "";
    };
  }, [size, xDomain]);

  // Redraw in place when curves or markers change — this keeps zoom and pan.
  useEffect(() => {
    const chart = chartRef.current;
    const options = optionsRef.current;
    if (!chart || !options) return;
    if (drawnKeyRef.current === seriesKey) return;

    options.data = toData(latestRef.current.series, latestRef.current.markers);
    chart.draw();
    drawnKeyRef.current = seriesKey;
  }, [seriesKey]);

  return (
    <div
      ref={frameRef}
      role="group"
      aria-label="Interactive function graph"
      className="relative w-full overflow-hidden rounded-xl border border-line/80 bg-[var(--plot-bg)]"
    >
      <div
        ref={hostRef}
        className="mathviz-plot w-full"
        style={{ height: size?.height ?? 420 }}
      />

      {hover && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute z-10 flex items-center gap-2 rounded-lg border border-line bg-panel/90 px-2.5 py-1 font-mono text-[11px] tabular-nums text-ink shadow-sm backdrop-blur"
          style={{ left: OVERLAY_OFFSET.left, top: OVERLAY_OFFSET.top }}
        >
          <span>
            <span className="text-muted">x</span> {formatNumber(hover.x, 3)}
          </span>
          <span className="h-3 w-px bg-line" />
          <span>
            <span className="text-muted">y</span> {formatNumber(hover.y, 3)}
          </span>
        </div>
      )}

      {series.length === 0 && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center px-6">
          <div className="max-w-xs rounded-xl border border-line bg-panel/95 px-4 py-3 text-center text-sm text-muted shadow-sm backdrop-blur">
            <span className="block font-medium text-ink">Nothing to plot yet</span>
            <span className="mt-0.5 block text-xs">
              Enter a valid function of x to see its graph.
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
