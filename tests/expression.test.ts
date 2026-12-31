import katex from "katex";
import { describe, expect, it } from "vitest";
import { normalizeExpression, parseExpression, symbolicDerivative } from "@/lib/expression";

function ok(input: string) {
  const result = parseExpression(input);
  if (result.status !== "ok") {
    throw new Error(`Expected "${input}" to parse, got ${JSON.stringify(result)}`);
  }
  return result;
}

function errorFor(input: string): string {
  const result = parseExpression(input);
  if (result.status !== "error") {
    throw new Error(`Expected "${input}" to fail, got ${JSON.stringify(result)}`);
  }
  return result.message;
}

describe("normalizeExpression", () => {
  it("trims input and keeps a plain expression intact", () => {
    expect(normalizeExpression("  x^2 - 4x + 3  ")).toBe("x^2 - 4x + 3");
  });

  it("strips an optional y = or f(x) = prefix", () => {
    expect(normalizeExpression("y = 2x + 1")).toBe("2x + 1");
    expect(normalizeExpression("y=x")).toBe("x");
    expect(normalizeExpression("f(x) = x^2")).toBe("x^2");
    expect(normalizeExpression("f(x)=sin(x)")).toBe("sin(x)");
  });

  it("returns an empty string for blank input or a bare prefix", () => {
    expect(normalizeExpression("   ")).toBe("");
    expect(normalizeExpression("y = ")).toBe("");
  });

  it("converts unicode math symbols", () => {
    expect(normalizeExpression("x² − 4×x ÷ 2 + π")).toBe("x^2 - 4*x / 2 + pi");
    expect(normalizeExpression("√(x) + 2·x")).toBe("sqrt(x) + 2*x");
  });

  it("turns x(…) into x*(…) but leaves real function names alone", () => {
    expect(normalizeExpression("x(x + 1)")).toBe("x*(x + 1)");
    expect(normalizeExpression("x(x(x + 1))")).toBe("x*(x*(x + 1))");
    expect(normalizeExpression("max(x, 2) + exp(x)")).toBe("max(x, 2) + exp(x)");
    expect(normalizeExpression("2x(x - 1)")).toBe("2x*(x - 1)");
  });

  it("turns simple absolute value bars into abs(…)", () => {
    expect(normalizeExpression("|x - 2| + 1")).toBe("abs(x - 2) + 1");
    expect(normalizeExpression("2|x|")).toBe("2abs(x)");
    expect(normalizeExpression("|x + 1| - |x - 1|")).toBe("abs(x + 1) - abs(x - 1)");
  });
});

describe("parseExpression — valid input", () => {
  it("evaluates the example quadratic", () => {
    const parsed = ok("x^2 - 4x + 3");
    expect(parsed.evaluate(2)).toBe(-1);
    expect(parsed.evaluate(0)).toBe(3);
    expect(parsed.evaluate(1)).toBe(0);
    expect(parsed.evaluate(3)).toBe(0);
    expect(parsed.evaluate(10)).toBe(63);
  });

  it("supports implicit multiplication", () => {
    expect(ok("4x").evaluate(5)).toBe(20);
    expect(ok("2x^2").evaluate(3)).toBe(18);
    expect(ok("2(x+1)").evaluate(3)).toBe(8);
    expect(ok("(x+1)(x-1)").evaluate(4)).toBe(15);
    expect(ok("x(x+1)").evaluate(2)).toBe(6);
    expect(ok("x(3)").evaluate(2)).toBe(6);
    expect(ok("2sin(x)").evaluate(Math.PI / 2)).toBeCloseTo(2, 12);
    expect(ok("sin(x)cos(x)").evaluate(Math.PI / 4)).toBeCloseTo(0.5, 12);
    expect(ok("2e3x").evaluate(2)).toBe(4000);
    expect(ok("2e3").evaluate(0)).toBe(2000);
  });

  it("accepts y = / f(x) = prefixes and keeps the cleaned expression", () => {
    const line = ok("y = 2x + 1");
    expect(line.normalized).toBe("2x + 1");
    expect(line.evaluate(3)).toBe(7);

    const square = ok("f(x) = x^2");
    expect(square.normalized).toBe("x^2");
    expect(square.evaluate(3)).toBe(9);
  });

  it("accepts unicode input", () => {
    const parsed = ok("y = x² − 4x + 3");
    expect(parsed.evaluate(2)).toBe(-1);
    expect(ok("√(x)").evaluate(9)).toBe(3);
    expect(ok("|x|").evaluate(-4)).toBe(4);
  });

  it("knows the math constants", () => {
    expect(ok("pi").evaluate(0)).toBeCloseTo(Math.PI, 12);
    expect(ok("e").evaluate(0)).toBeCloseTo(Math.E, 12);
    expect(ok("tau").evaluate(0)).toBeCloseTo(2 * Math.PI, 12);
    expect(ok("phi").evaluate(0)).toBeCloseTo(1.618033988749895, 12);
    expect(ok("e^x").evaluate(1)).toBeCloseTo(Math.E, 12);
    expect(ok("2pi").evaluate(0)).toBeCloseTo(2 * Math.PI, 12);
  });

  it.each([
    ["sqrt(x)", 9, 3],
    ["cbrt(x)", -27, -3],
    ["abs(x - 5)", 2, 3],
    ["|x - 5|", 2, 3],
    ["floor(x)", 2.9, 2],
    ["ceil(x)", 2.1, 3],
    ["round(x)", 2.4, 2],
    ["sign(x)", -5, -1],
    ["min(x, 2)", 1, 1],
    ["max(x, 2)", 5, 5],
    ["atan2(x, 1)", 1, Math.PI / 4],
    ["pow(2, x)", 3, 8],
    ["mod(x, 4)", 10, 2],
    ["x % 4", 10, 2],
    ["nthRoot(x, 3)", 27, 3],
    ["x!", 5, 120],
    ["sinh(x)", 0, 0],
    ["cosh(x)", 0, 1],
    ["tanh(x)", 0, 0],
    ["asinh(x)", 0, 0],
    ["acosh(x)", 1, 0],
    ["atanh(x)", 0, 0],
    ["sin(x)", Math.PI / 2, 1],
    ["cos(x)", 0, 1],
    ["tan(x)", 0, 0],
    ["asin(x)", 1, Math.PI / 2],
    ["acos(x)", 1, 0],
    ["atan(x)", 1, Math.PI / 4],
    ["exp(x)", 1, Math.E],
    ["ln(x)", Math.E, 1],
    ["log(x)", Math.E ** 2, 2],
    ["log10(x)", 1000, 3],
    ["log2(x)", 8, 3],
  ])("evaluates %s at x = %d", (expression, x, expected) => {
    expect(ok(expression).evaluate(x)).toBeCloseTo(expected, 10);
  });

  it("returns non-finite values instead of throwing where a function is undefined", () => {
    expect(ok("sqrt(x)").evaluate(-1)).toBeNaN();
    expect(ok("ln(x)").evaluate(-1)).toBeNaN();
    expect(ok("ln(x)").evaluate(0)).toBe(-Infinity);
    expect(ok("1/x").evaluate(0)).toBe(Infinity);
    expect(ok("0/0").evaluate(0)).toBeNaN();
    expect(ok("x!").evaluate(-1)).toBeNaN();
    expect(ok("sqrt(x)").evaluate(Number.NaN)).toBeNaN();
    expect(ok("sqrt(x)").evaluate(Infinity)).toBeNaN();
  });
});

describe("parseExpression — LaTeX", () => {
  it("produces clean LaTeX for the example quadratic", () => {
    expect(ok("x^2 - 4x + 3").latex).toBe("{x}^{2}-4\\,x+3");
  });

  it("produces fractions, roots and readable function names", () => {
    expect(ok("1/x").latex).toBe("\\frac{1}{x}");
    expect(ok("sqrt(x)").latex).toContain("\\sqrt{");
    expect(ok("ln(x)").latex).toContain("\\ln\\left(");
    expect(ok("sin(x)").latex).toContain("\\sin\\left(");
    expect(ok("abs(x)").latex).toContain("\\left|");
  });

  it("renders every supported kind of formula with KaTeX", () => {
    const inputs = [
      "x^2 - 4x + 3",
      "sin(x)",
      "cos(x)cos(x)",
      "tan(x)",
      "1/x",
      "sqrt(x)",
      "cbrt(x)",
      "ln(x)",
      "log10(x)",
      "abs(x - 2)",
      "e^x",
      "x^3 - 3x",
      "floor(x)",
      "x!",
      "x mod 2",
      "atan2(x, 1)",
      "nthRoot(x, 3)",
      "min(x, 2)",
      "max(x, 2)",
      "pow(2, x)",
      "asinh(x)",
      "round(x, 2)",
      "pi",
    ];

    for (const input of inputs) {
      const { latex } = ok(input);
      expect(
        () => katex.renderToString(latex, { throwOnError: true, strict: "ignore" }),
        `KaTeX failed for ${input} -> ${latex}`,
      ).not.toThrow();
    }
  });
});

describe("parseExpression — friendly errors", () => {
  it("treats blank input as empty, not as an error", () => {
    expect(parseExpression("")).toEqual({ status: "empty" });
    expect(parseExpression("   \t ")).toEqual({ status: "empty" });
  });

  it("explains missing expressions after a prefix or a dangling operator", () => {
    expect(errorFor("y =")).toMatch(/missing expression/i);
    expect(errorFor("x^")).toMatch(/incomplete/i);
    expect(errorFor("sin(")).toMatch(/incomplete/i);
    expect(errorFor("x^2 +")).toMatch(/incomplete/i);
  });

  it("explains syntax errors in plain language", () => {
    expect(errorFor("(x + 1")).toMatch(/closing parenthesis/i);
    expect(errorFor("x + * 2")).toMatch(/value is missing before "\* 2"/i);
    expect(errorFor("sin(x))")).toMatch(/unexpected "\)"/i);
    expect(errorFor("2..3")).toMatch(/can't understand "\.3"/i);
    expect(errorFor("@x")).toMatch(/can't understand "@x"/i);
    expect(errorFor("1,2")).toMatch(/unexpected ","/i);
  });

  it("explains unknown symbols and functions", () => {
    expect(errorFor("foo(x)")).toMatch(/unknown function "foo"/i);
    expect(errorFor("import(2)")).toMatch(/unknown function "import"/i);
    expect(errorFor("evaluate(2)")).toMatch(/unknown function "evaluate"/i);
    expect(errorFor("y + 1")).toMatch(/unknown symbol "y"/i);
    expect(errorFor("x2")).toMatch(/unknown symbol "x2"/i);
    expect(errorFor("sin x")).toMatch(/"sin" is a function — write it with parentheses/i);
  });

  it("rejects assignments, arrays, strings and unsupported operators", () => {
    expect(errorFor("x = 2")).toMatch(/assignments aren't supported/i);
    expect(errorFor("g(x) = x^2")).toMatch(/assignments aren't supported/i);
    expect(errorFor("[1, 2]")).toMatch(/isn't supported/i);
    expect(errorFor('"hello"')).toMatch(/only real numbers/i);
    expect(errorFor("x and 2")).toMatch(/operator "and" isn't supported/i);
    expect(errorFor("x == 2")).toMatch(/operator "==" isn't supported/i);
    expect(errorFor("sin.constructor")).toMatch(/isn't supported/i);
  });

  it("reports unclosed absolute value bars and overly long input", () => {
    expect(errorFor("|x + 1")).toMatch(/unclosed absolute value bar/i);
    expect(errorFor("x+".repeat(250) + "x")).toMatch(/too long/i);
  });

  it("never throws, whatever the input", () => {
    const weird = [
      "(((((",
      "))))",
      "x^^2",
      "sin(",
      "x/ /2",
      "%%%",
      "|",
      "@@",
      "x +",
      "3..2",
      "\u0000",
      "🧮",
    ];
    for (const input of weird) {
      expect(() => parseExpression(input)).not.toThrow();
      expect(parseExpression(input).status).not.toBe("ok");
    }
  });

  it("still accepts valid expressions that merely look unusual", () => {
    expect(ok("x!x!").evaluate(3)).toBe(36);
    expect(ok("||x||").evaluate(-3)).toBe(3);
  });

  it("rejects numbers separated only by spaces", () => {
    expect(errorFor("2 3 4")).toMatch(/can't understand|value|operator/i);
  });
});

describe("reciprocal trigonometric and hyperbolic functions", () => {
  it("evaluates sec, csc, cot, sech, csch and coth", () => {
    expect(ok("sec(x)").evaluate(0)).toBe(1);
    expect(ok("sec(x)").evaluate(Math.PI / 3)).toBeCloseTo(2, 12);
    expect(ok("csc(x)").evaluate(Math.PI / 2)).toBe(1);
    expect(ok("csc(x)").evaluate(Math.PI / 6)).toBeCloseTo(2, 12);
    expect(ok("cot(x)").evaluate(Math.PI / 4)).toBeCloseTo(1, 12);
    expect(ok("cot(x)").evaluate(Math.PI / 2)).toBeCloseTo(0, 12);
    expect(ok("sech(x)").evaluate(0)).toBe(1);
    expect(ok("csch(x)").evaluate(1)).toBeCloseTo(1 / Math.sinh(1), 12);
    expect(ok("coth(x)").evaluate(1)).toBeCloseTo(1 / Math.tanh(1), 12);
  });

  it("renders LaTeX for the reciprocal functions", () => {
    const parsed = ok("sec(x) + coth(x)");
    expect(parsed.latex).toContain("\\sec");
    expect(parsed.latex).toContain("\\coth");
    expect(() => katex.renderToString(parsed.latex)).not.toThrow();
  });

  it("never returns a finite value at a pole", () => {
    // mathjs may hand back NaN or ±Infinity depending on the function; the
    // rest of MathViz only relies on non-finite values marking a break.
    expect(Number.isFinite(ok("csc(x)").evaluate(0))).toBe(false);
    expect(Number.isFinite(ok("cot(x)").evaluate(0))).toBe(false);
  });

  it("returns finite values away from poles", () => {
    expect(ok("sec(x)").evaluate(Math.PI)).toBeCloseTo(-1, 12);
  });
});

describe("symbolicDerivative", () => {
  it("differentiates polynomials and reports the simplified LaTeX", () => {
    const derivative = symbolicDerivative("x^2 - 4x + 3");
    expect(derivative).not.toBeNull();
    expect(derivative?.evaluate(2)).toBeCloseTo(0, 12);
    expect(derivative?.evaluate(5)).toBeCloseTo(6, 12);
    expect(derivative?.latex).toContain("x");
    expect(() => katex.renderToString(derivative?.latex ?? "")).not.toThrow();
  });

  it("handles tan and tanh via the reciprocal functions", () => {
    const tan = symbolicDerivative("tan(x)");
    expect(tan).not.toBeNull();
    expect(tan?.evaluate(Math.PI / 4)).toBeCloseTo(2, 10);
    const tanh = symbolicDerivative("tanh(x)");
    expect(tanh).not.toBeNull();
    expect(tanh?.evaluate(0)).toBeCloseTo(1, 10);
    expect(tanh?.evaluate(1)).toBeCloseTo(1 / Math.cosh(1) ** 2, 10);
  });

  it("rewrites ln, log2 and log10 before differentiating", () => {
    const ln = symbolicDerivative("ln(x)");
    expect(ln).not.toBeNull();
    expect(ln?.evaluate(2)).toBeCloseTo(0.5, 10);
    const log2 = symbolicDerivative("log2(x)");
    expect(log2).not.toBeNull();
    expect(log2?.evaluate(2)).toBeCloseTo(1 / (2 * Math.LN2), 10);
    const log10 = symbolicDerivative("log10(x)");
    expect(log10).not.toBeNull();
    expect(log10?.evaluate(10)).toBeCloseTo(1 / (10 * Math.LN10), 10);
  });

  it("returns null for functions mathjs cannot differentiate symbolically", () => {
    expect(symbolicDerivative("floor(x)")).toBeNull();
    expect(symbolicDerivative("not a function")).toBeNull();
  });

  it("only produces derivatives that the safe parser can evaluate", () => {
    for (const expression of ["sin(x)", "cos(x)", "exp(x)", "sqrt(x)", "abs(x)", "x^3 - 3x"]) {
      const derivative = symbolicDerivative(expression);
      expect(derivative, expression).not.toBeNull();
      expect(derivative?.normalized).toBeTruthy();
      expect(parseExpression(derivative?.normalized ?? "").status).toBe("ok");
    }
  });
});
