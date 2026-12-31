import { describe, expect, it } from "vitest";
import { analyzeFunctions } from "@/lib/analysis";
import { parseExpression, symbolicDerivative } from "@/lib/expression";

const FULL = { min: -10, max: 10 };

function near(actual: number, expected: number, tolerance = 1e-4) {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
}

function only(expressions: string[], domain = FULL) {
  const analysis = analyzeFunctions(expressions, domain);
  expect(analysis.functions).toHaveLength(expressions.length);
  return analysis;
}

describe("analyzeFunctions: roots and extrema", () => {
  it("finds the roots and vertex of x^2 - 4x + 3", () => {
    const { functions } = only(["x^2 - 4x + 3"]);
    const f = functions[0];

    expect(f.roots).toHaveLength(2);
    near(f.roots[0].x, 1);
    near(f.roots[1].x, 3);
    expect(f.roots.map((root) => root.y)).toEqual([0, 0]);

    expect(f.extrema).toHaveLength(1);
    near(f.extrema[0].x, 2);
    near(f.extrema[0].y, -1);
    expect(f.extrema[0].kind).toBe("minimum");
  });

  it("finds roots and extrema of x^3 - 3x", () => {
    const { functions } = only(["x^3 - 3x"]);
    const f = functions[0];

    expect(f.roots).toHaveLength(3);
    near(f.roots[0].x, -Math.sqrt(3));
    near(f.roots[1].x, 0, 1e-6);
    near(f.roots[2].x, Math.sqrt(3));

    expect(f.extrema).toHaveLength(2);
    expect(f.extrema[0].kind).toBe("maximum");
    near(f.extrema[0].x, -1);
    near(f.extrema[0].y, 2);
    expect(f.extrema[1].kind).toBe("minimum");
    near(f.extrema[1].x, 1);
    near(f.extrema[1].y, -2);
  });

  it("finds a double root where the curve only touches the x-axis", () => {
    const { functions } = only(["(x - 1)^2"]);
    expect(functions[0].roots).toHaveLength(1);
    near(functions[0].roots[0].x, 1);
    expect(functions[0].extrema).toHaveLength(1);
    near(functions[0].extrema[0].x, 1);
    near(functions[0].extrema[0].y, 0);
    expect(functions[0].extrema[0].kind).toBe("minimum");
  });

  it("finds a root and minimum of x^4 at the origin", () => {
    const { functions } = only(["x^4"]);
    expect(functions[0].roots).toHaveLength(1);
    near(functions[0].roots[0].x, 0, 1e-6);
    expect(functions[0].extrema).toHaveLength(1);
    near(functions[0].extrema[0].x, 0, 1e-5);
    near(functions[0].extrema[0].y, 0, 1e-9);
    expect(functions[0].extrema[0].kind).toBe("minimum");
  });

  it("finds the touching roots and extrema of cos(x) - 1", () => {
    const { functions } = only(["cos(x) - 1"]);
    const roots = functions[0].roots.map((root) => root.x);
    expect(roots).toHaveLength(3);
    near(roots[0], -2 * Math.PI);
    near(roots[1], 0, 1e-6);
    near(roots[2], 2 * Math.PI);

    const extrema = functions[0].extrema;
    expect(extrema).toHaveLength(7);
    const maxima = extrema.filter((p) => p.kind === "maximum").map((p) => p.x).sort((a, b) => a - b);
    expect(maxima).toHaveLength(3);
    [-2 * Math.PI, 0, 2 * Math.PI].forEach((expected, i) => near(maxima[i], expected));
    for (const p of extrema.filter((point) => point.kind === "maximum")) near(p.y, 0, 1e-6);
    const minima = extrema.filter((p) => p.kind === "minimum").sort((a, b) => a.x - b.x);
    expect(minima).toHaveLength(4);
    [-3 * Math.PI, -Math.PI, Math.PI, 3 * Math.PI].forEach((expected, i) => near(minima[i].x, expected));
    for (const p of minima) near(p.y, -2);
  });

  it("reports no roots for x^2 + 1 and finds its minimum", () => {
    const { functions } = only(["x^2 + 1"]);
    expect(functions[0].roots).toEqual([]);
    expect(functions[0].extrema).toHaveLength(1);
    near(functions[0].extrema[0].x, 0, 1e-6);
    near(functions[0].extrema[0].y, 1);
    expect(functions[0].extrema[0].kind).toBe("minimum");
  });

  it("finds all roots and extrema of sin(x) on [-10, 10]", () => {
    const { functions } = only(["sin(x)"]);
    const roots = functions[0].roots.map((root) => root.x);
    expect(roots).toHaveLength(7);
    [-3, -2, -1, 0, 1, 2, 3].forEach((k, index) => near(roots[index], k * Math.PI));

    const maxima = functions[0].extrema.filter((p) => p.kind === "maximum");
    const minima = functions[0].extrema.filter((p) => p.kind === "minimum");
    expect(maxima).toHaveLength(3);
    expect(minima).toHaveLength(3);
    const maxXs = maxima.map((p) => p.x).sort((a, b) => a - b);
    const minXs = minima.map((p) => p.x).sort((a, b) => a - b);
    [-3 * Math.PI / 2, Math.PI / 2, 5 * Math.PI / 2].forEach((expected, i) => near(maxXs[i], expected));
    [-5 * Math.PI / 2, -Math.PI / 2, 3 * Math.PI / 2].forEach((expected, i) => near(minXs[i], expected));
    for (const p of functions[0].extrema) near(Math.abs(p.y), 1, 1e-6);
  });

  it("respects a custom x-range", () => {
    const { functions } = only(["x^2 - 4x + 3"], { min: 0, max: 5 });
    expect(functions[0].roots.map((root) => root.x)).toHaveLength(2);
    near(functions[0].roots[0].x, 1);
    near(functions[0].roots[1].x, 3);
    expect(functions[0].extrema).toHaveLength(1);
    near(functions[0].extrema[0].x, 2);
  });

  it("only reports features inside the requested x-range", () => {
    const { functions } = only(["x^2 - 4x + 3"], { min: 2.5, max: 8 });
    expect(functions[0].roots.map((root) => root.x)).toHaveLength(1);
    near(functions[0].roots[0].x, 3);
    expect(functions[0].extrema).toEqual([]);
  });
});

describe("analyzeFunctions: derivatives", () => {
  it("computes the derivative of a polynomial in closed form", () => {
    const { functions } = only(["x^2 - 4x + 3"]);
    const derivative = functions[0].derivative;
    expect(derivative).not.toBeNull();
    const parsed = parseExpression(derivative!.expression);
    expect(parsed.status).toBe("ok");
    if (parsed.status !== "ok") return;
    near(parsed.evaluate(0), -4);
    near(parsed.evaluate(2), 0);
    near(parsed.evaluate(4), 4);
    expect(derivative!.latex.length).toBeGreaterThan(0);
  });

  it("computes trig, reciprocal-trig and log derivatives", () => {
    const { functions } = only(["sin(x)", "tan(x)", "ln(x)"], { min: 0.1, max: 4 });
    const check = (index: number, x: number, expected: number) => {
      const derivative = functions[index].derivative;
      expect(derivative).not.toBeNull();
      const parsed = parseExpression(derivative!.expression);
      expect(parsed.status).toBe("ok");
      if (parsed.status === "ok") near(parsed.evaluate(x), expected, 1e-6);
    };
    check(0, 1, Math.cos(1));
    check(1, 0.5, 1 / Math.cos(0.5) ** 2);
    check(2, 2, 0.5);
  });

  it("falls back to a numeric derivative when no closed form is available", () => {
    const { functions } = only(["floor(x)"], { min: -2, max: 2 });
    expect(functions[0].derivative).toBeNull();
    expect(functions[0].extrema).toEqual([]);
    expect(functions[0].roots).toEqual([]);
  });

  it("does not show a broken closed form for cbrt on a domain with negatives", () => {
    const { functions } = only(["cbrt(x)"], { min: -8, max: 8 });
    expect(functions[0].roots).toHaveLength(1);
    near(functions[0].roots[0].x, 0, 1e-6);
    expect(functions[0].extrema).toEqual([]);
    expect(functions[0].derivative).toBeNull();
  });

  it("exposes symbolicDerivative for supported expressions", () => {
    const symbolic = symbolicDerivative("x^3 - 3x");
    expect(symbolic).not.toBeNull();
    const parsed = parseExpression(symbolic!.normalized);
    expect(parsed.status).toBe("ok");
    if (parsed.status === "ok") {
      near(parsed.evaluate(2), 9);
      near(parsed.evaluate(-1), 0);
    }
    expect(symbolicDerivative("floor(x)")).toBeNull();
    expect(symbolicDerivative("min(x, 2)")).toBeNull();
  });
});

describe("analyzeFunctions: poles and domain edges", () => {
  it("does not mistake the pole of 1/x for a root or extremum", () => {
    const domain = { min: -5, max: 5 };
    const { functions } = only(["1 / x"], domain);
    expect(functions[0].roots).toEqual([]);
    expect(functions[0].extrema).toEqual([]);
    const parsed = parseExpression(functions[0].derivative!.expression);
    if (parsed.status === "ok") {
      near(parsed.evaluate(2), -0.25);
      expect(Number.isFinite(parsed.evaluate(0))).toBe(false);
    }
  });

  it("does not mistake the pole of 1/x^2 for a maximum", () => {
    const domain = { min: -5, max: 5 };
    const { functions } = only(["1 / x^2"], domain);
    expect(functions[0].roots).toEqual([]);
    expect(functions[0].extrema).toEqual([]);
  });

  it("does not mistake the pole of log|x| for a minimum", () => {
    const domain = { min: -5, max: 5 };
    const { functions } = only(["log(abs(x))"], domain);
    const roots = functions[0].roots.map((root) => root.x);
    expect(roots).toHaveLength(2);
    near(roots[0], -1);
    near(roots[1], 1);
    expect(functions[0].extrema).toEqual([]);
  });

  it("finds only real roots of tan(x), skipping its poles", () => {
    const { functions } = only(["tan(x)"], { min: -5, max: 5 });
    const roots = functions[0].roots.map((root) => root.x).sort((a, b) => a - b);
    expect(roots).toHaveLength(3);
    near(roots[0], -Math.PI);
    near(roots[1], 0, 1e-6);
    near(roots[2], Math.PI);
    expect(functions[0].extrema).toEqual([]);
  });

  it("finds the cusp minimum and root of |x|", () => {
    const { functions } = only(["abs(x)"]);
    expect(functions[0].roots).toHaveLength(1);
    near(functions[0].roots[0].x, 0, 1e-6);
    expect(functions[0].extrema).toHaveLength(1);
    near(functions[0].extrema[0].x, 0, 1e-6);
    near(functions[0].extrema[0].y, 0, 1e-6);
    expect(functions[0].extrema[0].kind).toBe("minimum");
    const derivative = functions[0].derivative;
    expect(derivative).not.toBeNull();
    const parsed = parseExpression(derivative!.expression);
    if (parsed.status === "ok") {
      near(parsed.evaluate(2), 1);
      near(parsed.evaluate(-2), -1);
      expect(Number.isNaN(parsed.evaluate(0))).toBe(true);
    }
  });

  it("finds the domain-edge root of sqrt(x)", () => {
    const { functions } = only(["sqrt(x)"]);
    expect(functions[0].roots).toHaveLength(1);
    near(functions[0].roots[0].x, 0, 1e-6);
    expect(functions[0].extrema).toEqual([]);
  });

  it("does not report a root for sqrt(x) + 1", () => {
    const { functions } = only(["sqrt(x) + 1"]);
    expect(functions[0].roots).toEqual([]);
    expect(functions[0].extrema).toEqual([]);
  });

  it("handles the semicircle sqrt(1 - x^2): two edge roots and a maximum", () => {
    const { functions } = only(["sqrt(1 - x^2)"]);
    const roots = functions[0].roots.map((root) => root.x);
    expect(roots).toHaveLength(2);
    near(roots[0], -1, 1e-5);
    near(roots[1], 1, 1e-5);
    expect(functions[0].extrema).toHaveLength(1);
    near(functions[0].extrema[0].x, 0, 1e-6);
    near(functions[0].extrema[0].y, 1);
    expect(functions[0].extrema[0].kind).toBe("maximum");
  });

  it("finds no roots for exp(x)", () => {
    const { functions } = only(["exp(x)"]);
    expect(functions[0].roots).toEqual([]);
    expect(functions[0].extrema).toEqual([]);
  });
});

describe("analyzeFunctions: intersections", () => {
  it("finds where x^2 and 2x meet", () => {
    const { intersections } = only(["x^2", "2x"]);
    expect(intersections).toHaveLength(2);
    near(intersections[0].x, 0, 1e-6);
    near(intersections[0].y, 0, 1e-6);
    near(intersections[1].x, 2);
    near(intersections[1].y, 4);
    expect(intersections[0]).toMatchObject({ a: 0, b: 1 });
  });

  it("finds tangent intersections of x^2 and 0", () => {
    const { intersections } = only(["x^2", "0"]);
    expect(intersections).toHaveLength(1);
    near(intersections[0].x, 0, 1e-5);
    near(intersections[0].y, 0, 1e-5);
  });

  it("finds sin(x) = cos(x) on [-3.2, 3.2]", () => {
    const { intersections } = only(["sin(x)", "cos(x)"], { min: -3.2, max: 3.2 });
    const xs = intersections.map((p) => p.x).sort((a, b) => a - b);
    expect(xs).toHaveLength(2);
    near(xs[0], -3 * Math.PI / 4);
    near(xs[1], Math.PI / 4);
    for (const point of intersections) {
      near(point.y, point.x < 0 ? -Math.SQRT1_2 : Math.SQRT1_2, 1e-5);
    }
  });

  it("respects domains when intersecting sqrt(x) and x - 1", () => {
    const { intersections } = only(["sqrt(x)", "x - 1"], { min: -2, max: 5 });
    expect(intersections).toHaveLength(1);
    near(intersections[0].x, (3 + Math.sqrt(5)) / 2);
    near(intersections[0].y, (1 + Math.sqrt(5)) / 2);
  });

  it("reports no intersections for identical or coincident functions", () => {
    expect(only(["x^2", "x^2"]).intersections).toEqual([]);
    expect(only(["sin(x)^2 + cos(x)^2", "1"]).intersections).toEqual([]);
    expect(only(["x^2", "x^2 + 1"]).intersections).toEqual([]);
  });

  it("handles three functions", () => {
    const analysis = only(["x", "-x", "0"]);
    expect(analysis.functions).toHaveLength(3);
    // Every pair meets at the origin.
    expect(analysis.intersections).toHaveLength(3);
    for (const point of analysis.intersections) {
      near(point.x, 0, 1e-6);
      near(point.y, 0, 1e-6);
    }
  });
});

describe("analyzeFunctions: validation", () => {
  it("rejects empty input, invalid ranges and invalid expressions", () => {
    expect(() => analyzeFunctions([], FULL)).toThrow();
    expect(() => analyzeFunctions(["x"], { min: 1, max: 1 })).toThrow();
    expect(() => analyzeFunctions(["x"], { min: 2, max: 1 })).toThrow();
    expect(() => analyzeFunctions(["x"], { min: Number.NaN, max: 1 })).toThrow();
    expect(() => analyzeFunctions(["x +"], FULL)).toThrow();
    expect(() => analyzeFunctions(["foo(x)"], FULL)).toThrow();
  });

  it("returns normalized expressions and KaTeX for each function", () => {
    const analysis = only(["y = x^2 - 1"]);
    expect(analysis.functions[0].expression).toBe("x^2 - 1");
    expect(analysis.functions[0].latex.length).toBeGreaterThan(0);
    expect(analysis.domain).toEqual(FULL);
  });
});
