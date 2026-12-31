import type { AnalysisResult } from "./analysis";
import { CURVE_COLORS } from "./colors";
import { formatPoint } from "./format";
import type { Focus } from "./interpret";

/**
 * Pure helpers that turn MathViz's computed analysis into markers for the
 * graph. The language model never contributes coordinates here.
 */

export type MarkerKind = "root" | "minimum" | "maximum" | "intersection";

export interface PlotMarker {
  id: string;
  kind: MarkerKind;
  x: number;
  y: number;
  /** Text drawn next to the marker on the graph. */
  label: string;
  /** Dots stay visible without a label when a category has many points. */
  showLabel: boolean;
  /** Curve color of the function the feature belongs to. */
  color: string;
}

// Periodic functions can have many features in a wide window; cap the dots so
// the plot stays readable and cap the text labels even further.
const ROOT_MARKER_LIMIT = 16;
const ROOT_LABEL_LIMIT = 8;
const EXTREMUM_MARKER_LIMIT = 12;
const EXTREMUM_LABEL_LIMIT = 6;
const INTERSECTION_MARKER_LIMIT = 12;
const INTERSECTION_LABEL_LIMIT = 6;

function colorAt(index: number): string {
  return CURVE_COLORS[index % CURVE_COLORS.length];
}

/**
 * Chooses which computed features to draw for an AI result:
 * - roots → when the request is about roots or a general overview,
 * - extrema → when about extrema or an overview,
 * - intersections → when about intersections or an overview, with 2+ curves.
 */
export function buildPlotMarkers(
  analysis: AnalysisResult,
  focus: readonly Focus[],
): PlotMarker[] {
  const showRoots = focus.includes("roots") || focus.includes("overview");
  const showExtrema = focus.includes("extrema") || focus.includes("overview");
  const showIntersections =
    analysis.functions.length > 1 &&
    (focus.includes("intersections") || focus.includes("overview"));

  const markers: PlotMarker[] = [];

  if (showRoots) {
    let count = 0;
    for (let index = 0; index < analysis.functions.length; index += 1) {
      const roots = [...analysis.functions[index].roots].sort((a, b) => a.x - b.x);
      for (const root of roots) {
        if (count >= ROOT_MARKER_LIMIT) break;
        markers.push({
          id: `root-${index}-${count}`,
          kind: "root",
          x: root.x,
          y: root.y,
          label: formatPoint(root.x, root.y),
          showLabel: count < ROOT_LABEL_LIMIT,
          color: colorAt(index),
        });
        count += 1;
      }
    }
  }

  if (showExtrema) {
    let count = 0;
    for (let index = 0; index < analysis.functions.length; index += 1) {
      const extrema = [...analysis.functions[index].extrema].sort((a, b) => a.x - b.x);
      for (const point of extrema) {
        if (count >= EXTREMUM_MARKER_LIMIT) break;
        const word = point.kind === "minimum" ? "min" : "max";
        markers.push({
          id: `extremum-${index}-${count}`,
          kind: point.kind,
          x: point.x,
          y: point.y,
          label: `${word} ${formatPoint(point.x, point.y)}`,
          showLabel: count < EXTREMUM_LABEL_LIMIT,
          color: colorAt(index),
        });
        count += 1;
      }
    }
  }

  if (showIntersections) {
    const intersections = [...analysis.intersections].sort((a, b) => a.x - b.x);
    intersections.slice(0, INTERSECTION_MARKER_LIMIT).forEach((point, index) => {
      markers.push({
        id: `intersection-${index}`,
        kind: "intersection",
        x: point.x,
        y: point.y,
        label: formatPoint(point.x, point.y),
        showLabel: index < INTERSECTION_LABEL_LIMIT,
        color: colorAt(point.a),
      });
    });
  }

  return markers;
}

/** Short summary of the markers drawn, e.g. "2 roots · 1 minimum". */
export function describeMarkers(markers: readonly PlotMarker[]): string {
  const roots = markers.filter((marker) => marker.kind === "root").length;
  const minimums = markers.filter((marker) => marker.kind === "minimum").length;
  const maximums = markers.filter((marker) => marker.kind === "maximum").length;
  const intersections = markers.filter((marker) => marker.kind === "intersection").length;

  const parts: string[] = [];
  if (roots > 0) parts.push(`${roots} ${roots === 1 ? "root" : "roots"}`);
  if (minimums > 0) parts.push(`${minimums} ${minimums === 1 ? "minimum" : "minima"}`);
  if (maximums > 0) parts.push(`${maximums} ${maximums === 1 ? "maximum" : "maxima"}`);
  if (intersections > 0) {
    parts.push(`${intersections} ${intersections === 1 ? "intersection" : "intersections"}`);
  }
  return parts.join(" · ");
}
