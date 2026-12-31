import { describe, expect, it } from "vitest";
import { analyzeFunctions, type AnalysisResult } from "@/lib/analysis";
import { CURVE_COLORS } from "@/lib/colors";
import { formatPoint } from "@/lib/format";
import { buildPlotMarkers, describeMarkers } from "@/lib/markers";
import type { Focus } from "@/lib/interpret";

const DOMAIN = { min: -10, max: 10 };

function markersFor(expressions: string[], focus: Focus[], domain = DOMAIN) {
  return buildPlotMarkers(analyzeFunctions(expressions, domain), focus);
}

describe("formatPoint", () => {
  it("formats coordinates with the requested precision", () => {
    expect(formatPoint(1, 0)).toBe("(1, 0)");
    expect(formatPoint(1.23456, -0.5, 3)).toBe("(1.235, -0.5)");
    expect(formatPoint(Math.sqrt(3), 2, 4)).toBe("(1.7321, 2)");
    expect(formatPoint(0.00001234, 0)).toBe("(1.23e-5, 0)");
  });
});

describe("buildPlotMarkers", () => {
  it("shows root markers only when roots (or an overview) were requested", () => {
    const markers = markersFor(["x^2 - 4x + 3"], ["graph", "roots"]);
    expect(markers).toHaveLength(2);
    expect(markers.map((m) => m.kind)).toEqual(["root", "root"]);
    expect(markers[0].x).toBeCloseTo(1, 9);
    expect(markers[0].y).toBe(0);
    expect(markers[1].x).toBeCloseTo(3, 9);
    expect(markers[0].label).toBe("(1, 0)");
    expect(markers[1].label).toBe("(3, 0)");
    expect(markers.every((m) => m.showLabel)).toBe(true);
    expect(markers.every((m) => m.color === CURVE_COLORS[0])).toBe(true);

    expect(markersFor(["x^2 - 4x + 3"], ["graph"])).toEqual([]);
  });

  it("shows extrema markers only when extrema (or an overview) were requested", () => {
    const extremaOnly = markersFor(["x^3 - 3x"], ["extrema"]);
    expect(extremaOnly.map((m) => m.kind)).toEqual(["maximum", "minimum"]);
    expect(extremaOnly[0].x).toBeCloseTo(-1, 6);
    expect(extremaOnly[0].y).toBeCloseTo(2, 6);
    expect(extremaOnly[0].label).toBe("max (-1, 2)");
    expect(extremaOnly[1].x).toBeCloseTo(1, 6);
    expect(extremaOnly[1].y).toBeCloseTo(-2, 6);
    expect(extremaOnly[1].label).toBe("min (1, -2)");

    // A roots-only request must not add extrema markers.
    const rootsOnly = markersFor(["x^3 - 3x"], ["roots"]);
    expect(rootsOnly.map((m) => m.kind)).toEqual(["root", "root", "root"]);

    // A derivative-only request has no feature markers at all.
    expect(markersFor(["x^3 - 3x"], ["derivative"])).toEqual([]);
  });

  it("includes both roots and extrema for an overview", () => {
    const markers = markersFor(["x^2 - 4x + 3"], ["overview"]);
    expect(markers.map((m) => m.kind)).toEqual(["root", "root", "minimum"]);
    expect(markers[2].x).toBeCloseTo(2, 6);
    expect(markers[2].y).toBeCloseTo(-1, 6);
    expect(markers[2].label).toBe("min (2, -1)");
  });

  it("shows intersection markers only with two or more curves and a matching focus", () => {
    const both = markersFor(["x^2", "2x"], ["intersections"]);
    expect(both).toHaveLength(2);
    expect(both.map((m) => m.kind)).toEqual(["intersection", "intersection"]);
    expect(both[0].x).toBe(0);
    expect(both[0].y).toBe(0);
    expect(both[1].x).toBeCloseTo(2, 9);
    expect(both[1].y).toBeCloseTo(4, 9);
    expect(both[0].label).toBe("(0, 0)");
    expect(both[1].label).toBe("(2, 4)");
    // Intersections take the color of the first curve in the pair.
    expect(both.every((m) => m.color === CURVE_COLORS[0])).toBe(true);

    // A roots-only request shows roots but never intersections.
    const rootsOnly = markersFor(["x^2", "2x"], ["graph", "roots"]);
    expect(rootsOnly.every((m) => m.kind === "root")).toBe(true);
    expect(rootsOnly.length).toBeGreaterThan(0);

    // Intersections are a multi-curve concept.
    expect(markersFor(["x^2"], ["intersections"])).toEqual([]);

    // Overview on two curves includes intersections too.
    const overview = markersFor(["x^2", "2x"], ["overview"]);
    expect(overview.filter((m) => m.kind === "intersection")).toHaveLength(2);
  });

  it("colors markers by their function for multi-function requests", () => {
    const markers = markersFor(["x^2 - 4", "x^2 - 1"], ["roots"]);
    const first = markers.filter((m) => m.id.startsWith("root-0-"));
    const second = markers.filter((m) => m.id.startsWith("root-1-"));
    expect(first).toHaveLength(2);
    expect(second).toHaveLength(2);
    expect(first.every((m) => m.color === CURVE_COLORS[0])).toBe(true);
    expect(second.every((m) => m.color === CURVE_COLORS[1])).toBe(true);
  });

  it("caps dots and labels so periodic functions stay readable", () => {
    const manyRoots = Array.from({ length: 30 }, (_, i) => ({ x: i - 15, y: 0 }));
    const manyExtrema = Array.from({ length: 20 }, (_, i) => ({
      x: i + 0.5,
      y: i % 2 === 0 ? 1 : -1,
      kind: (i % 2 === 0 ? "maximum" : "minimum") as "maximum" | "minimum",
    }));
    const manyIntersections = Array.from({ length: 25 }, (_, i) => ({
      x: i,
      y: i,
      a: 0,
      b: 1,
    }));
    const synthetic: AnalysisResult = {
      domain: DOMAIN,
      functions: [
        { expression: "a", latex: "a", derivative: null, roots: manyRoots, extrema: manyExtrema },
        { expression: "b", latex: "b", derivative: null, roots: [], extrema: [] },
      ],
      intersections: manyIntersections,
    };

    const markers = buildPlotMarkers(synthetic, ["overview"]);
    const roots = markers.filter((m) => m.kind === "root");
    const extrema = markers.filter((m) => m.kind === "minimum" || m.kind === "maximum");
    const intersections = markers.filter((m) => m.kind === "intersection");

    expect(roots).toHaveLength(16);
    expect(roots.filter((m) => m.showLabel)).toHaveLength(8);
    expect(extrema).toHaveLength(12);
    expect(extrema.filter((m) => m.showLabel)).toHaveLength(6);
    expect(intersections).toHaveLength(12);
    expect(intersections.filter((m) => m.showLabel)).toHaveLength(6);

    // Every marker has a unique id so d3 datum keys and React keys stay unique.
    expect(new Set(markers.map((m) => m.id)).size).toBe(markers.length);
  });

  it("places markers exactly at the computed coordinates", () => {
    const analysis = analyzeFunctions(["sin(x)", "cos(x)"], { min: -3.2, max: 3.2 });
    const markers = buildPlotMarkers(analysis, ["overview"]);
    const intersections = markers.filter((m) => m.kind === "intersection");
    expect(intersections.map((m) => m.x)).toEqual(
      analysis.intersections.map((point) => point.x),
    );
    expect(intersections.map((m) => m.y)).toEqual(
      analysis.intersections.map((point) => point.y),
    );
  });
});

describe("describeMarkers", () => {
  it("summarizes counts with correct plurals", () => {
    expect(describeMarkers([])).toBe("");
    expect(describeMarkers(markersFor(["x^2 - 4x + 3"], ["graph", "roots"]))).toBe("2 roots");
    expect(describeMarkers(markersFor(["x^2 - 4x + 3"], ["overview"]))).toBe("2 roots · 1 minimum");
    expect(describeMarkers(markersFor(["sin(x)"], ["overview"], { min: -10, max: 10 }))).toMatch(
      /^7 roots · 3 minima · 3 maxima$/,
    );
    expect(describeMarkers(markersFor(["x^2", "2x"], ["intersections"]))).toBe("2 intersections");
    // Each curve contributes its root at (0, 0), so two root markers plus the
    // minimum of x^2 and the two intersections.
    expect(describeMarkers(markersFor(["x^2", "2x"], ["overview"]))).toBe(
      "2 roots · 1 minimum · 2 intersections",
    );
  });
});
