import { describe, expect, it } from "vitest";
import {
  EXPLANATION_SCHEMA,
  EXPLANATION_SYSTEM_PROMPT,
  INTERPRET_SCHEMA,
  INTERPRET_SYSTEM_PROMPT,
  buildExplanationPrompt,
  interpretPrompt,
  parseExplanation,
  parseInterpretation,
  sanitizeXRange,
  summarizeAnalysis,
} from "@/lib/server/interpret";
import { ModelError, type StructuredModel, type StructuredRequest } from "@/lib/server/model";
import { analyzeFunctions } from "@/lib/analysis";
import { FOCUS_VALUES, MAX_PROMPT_LENGTH } from "@/lib/interpret";

class FakeModel implements StructuredModel {
  readonly requests: StructuredRequest[] = [];
  private readonly replies: Array<unknown | Error>;

  constructor(replies: Array<unknown | Error>) {
    this.replies = [...replies];
  }

  async generateJson(request: StructuredRequest): Promise<unknown> {
    this.requests.push(request);
    if (this.replies.length === 0) throw new Error("FakeModel: no queued reply");
    const next = this.replies.shift();
    if (next instanceof Error) throw next;
    return next;
  }
}

function plan(overrides: Record<string, unknown> = {}) {
  return {
    functions: ["x^2 - 4x + 3"],
    xRange: { min: -10, max: 10 },
    focus: ["graph", "roots"],
    language: "en",
    ...overrides,
  };
}

function expectModelError(fn: () => unknown): ModelError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(ModelError);
    return error as ModelError;
  }
  throw new Error("Expected a ModelError to be thrown");
}

describe("interpretation pipeline", () => {
  it("interprets the example request and grounds the explanation in computed values", async () => {
    const model = new FakeModel([
      plan(),
      { explanation: "The parabola f1(x) = x^2 - 4x + 3 has roots at (1, 0) and (3, 0)." },
    ]);

    const result = await interpretPrompt(
      "  show x squared minus 4x plus 3 and its roots ",
      model,
    );

    expect(model.requests).toHaveLength(2);

    const [first, second] = model.requests;
    expect(first.system).toBe(INTERPRET_SYSTEM_PROMPT);
    expect(first.schema).toBe(INTERPRET_SCHEMA);
    expect(first.prompt).toContain("show x squared minus 4x plus 3 and its roots");
    expect(first.maxTokens).toBeGreaterThan(0);

    expect(second.system).toBe(EXPLANATION_SYSTEM_PROMPT);
    expect(second.schema).toBe(EXPLANATION_SCHEMA);
    // Step two receives the original request, the reply language, the focus
    // topics and the values computed by MathViz (not by the model).
    expect(second.prompt).toContain("show x squared minus 4x plus 3 and its roots");
    expect(second.prompt).toContain("REPLY LANGUAGE: en");
    expect(second.prompt).toContain("FOCUS: graph, roots");
    expect(second.prompt).toContain("f1(x) = x^2 - 4x + 3");
    expect(second.prompt).toContain('"roots":[{"x":1,"y":0},{"x":3,"y":0}]');
    expect(second.prompt).toContain('"kind":"minimum","x":2,"y":-1');
    expect(second.prompt).toContain('"derivative":"2 * x - 4"');
    expect(second.prompt).toContain('"from":-10,"to":10');

    expect(result.functions).toEqual(["x^2 - 4x + 3"]);
    expect(result.xRange).toEqual({ min: -10, max: 10 });
    expect(result.focus).toEqual(["graph", "roots"]);
    expect(result.language).toBe("en");
    expect(result.explanation).toContain("roots at (1, 0) and (3, 0)");
    const roots = result.analysis.functions[0].roots;
    expect(roots).toHaveLength(2);
    expect(roots[0].x).toBeCloseTo(1, 9);
    expect(roots[1].x).toBeCloseTo(3, 9);
    expect(result.analysis.functions[0].extrema[0]).toMatchObject({ kind: "minimum" });
    expect(result.analysis.functions[0].extrema[0].x).toBeCloseTo(2, 9);
    expect(result.analysis.functions[0].extrema[0].y).toBeCloseTo(-1, 9);
  });

  it("passes intersection values for two functions to the explanation step", async () => {
    const model = new FakeModel([
      plan({ functions: ["x^2", "2x"], focus: ["graph", "intersections"], xRange: { min: -5, max: 5 } }),
      { explanation: "f1 and f2 meet at (0, 0) and (2, 4)." },
    ]);

    const result = await interpretPrompt("where do x squared and 2x meet?", model);

    expect(result.analysis.intersections).toHaveLength(2);
    const explanationPrompt = model.requests[1].prompt;
    expect(explanationPrompt).toContain('"functions":["f1","f2"],"x":0,"y":0');
    expect(explanationPrompt).toContain('"functions":["f1","f2"],"x":2,"y":4');
    expect(explanationPrompt).toContain("FOCUS: graph, intersections");
  });

  it("keeps the user's language tag and passes Armenian text through unchanged", async () => {
    const armenian = "Ցույց տուր x^2 - 4 արմատները";
    const model = new FakeModel([
      plan({ language: "hy", focus: ["overview", "roots"] }),
      { explanation: "f1 ֆունկցիայի արմատներն են −2 և 2։" },
    ]);

    const result = await interpretPrompt(armenian, model);

    expect(result.language).toBe("hy");
    expect(model.requests[0].prompt).toContain(armenian);
    expect(model.requests[1].prompt).toContain(armenian);
    expect(model.requests[1].prompt).toContain("REPLY LANGUAGE: hy");
    expect(result.explanation).toContain("արմատներն են");
  });

  it("normalizes expressions and removes duplicates before analysing", async () => {
    const model = new FakeModel([
      plan({ functions: ["y = x^2", "`x^2`", "sin(x)"] }),
      { explanation: "ok" },
    ]);

    const result = await interpretPrompt("plot x squared and sin x", model);

    expect(result.functions).toEqual(["x^2", "sin(x)"]);
    expect(result.analysis.functions).toHaveLength(2);
    expect(model.requests[1].prompt).toContain("f1(x) = x^2\nf2(x) = sin(x)");
  });

  it("does not call the explanation step when the interpretation fails", async () => {
    const emptyModel = new FakeModel([plan({ functions: [] })]);
    const emptyError = await interpretPrompt("write me a poem", emptyModel).catch((e) => e);
    expect(emptyError).toBeInstanceOf(ModelError);
    expect((emptyError as ModelError).kind).toBe("invalid_plan");
    expect((emptyError as ModelError).userMessage).toMatch(/couldn't turn that into something MathViz can plot/i);
    expect(emptyModel.requests).toHaveLength(1);

    const invalidModel = new FakeModel([plan({ functions: ["foo(x)"] })]);
    const invalidError = await interpretPrompt("plot foo", invalidModel).catch((e) => e);
    expect(invalidError).toBeInstanceOf(ModelError);
    expect((invalidError as ModelError).kind).toBe("invalid_plan");
    expect(invalidModel.requests).toHaveLength(1);

    const tooManyModel = new FakeModel([
      plan({ functions: Array.from({ length: 9 }, (_, i) => `x + ${i}`) }),
    ]);
    const tooManyError = await interpretPrompt("plot nine lines", tooManyModel).catch((e) => e);
    expect(tooManyError).toBeInstanceOf(ModelError);
    expect((tooManyError as ModelError).kind).toBe("invalid_plan");
    expect((tooManyError as ModelError).userMessage).toContain("up to 8 functions");
    expect(tooManyModel.requests).toHaveLength(1);
  });

  it("propagates model failures from either step", async () => {
    const timeout = new ModelError("timeout", "took too long");
    await expect(interpretPrompt("plot x", new FakeModel([timeout]))).rejects.toBe(timeout);

    const firstOk = new FakeModel([
      plan(),
      new ModelError("invalid_output", "bad json"),
    ]);
    await expect(interpretPrompt("plot x", firstOk)).rejects.toMatchObject({
      kind: "invalid_output",
    });
    expect(firstOk.requests).toHaveLength(2);
  });

  it("rejects empty or over-long requests before calling the model", async () => {
    const model = new FakeModel([plan(), { explanation: "ok" }]);
    await expect(interpretPrompt("   ", model)).rejects.toBeInstanceOf(RangeError);
    await expect(
      interpretPrompt("x".repeat(MAX_PROMPT_LENGTH + 1), model),
    ).rejects.toBeInstanceOf(RangeError);
    expect(model.requests).toHaveLength(0);
  });

  it("accepts a request of exactly the maximum length", async () => {
    const model = new FakeModel([plan(), { explanation: "ok" }]);
    await expect(interpretPrompt("x".repeat(MAX_PROMPT_LENGTH), model)).resolves.toMatchObject({
      explanation: "ok",
    });
  });
});

describe("parseInterpretation", () => {
  it("parses a well-formed plan", () => {
    const parsed = parseInterpretation(plan({ language: "hy-AM", focus: ["roots", "roots", "bogus"] }));
    expect(parsed).toEqual({
      functions: ["x^2 - 4x + 3"],
      xRange: { min: -10, max: 10 },
      focus: ["roots"],
      language: "hy-am",
    });
  });

  it("defaults missing or invalid focus and language", () => {
    expect(parseInterpretation(plan({ focus: [] })).focus).toEqual(["overview"]);
    expect(parseInterpretation(plan({ focus: "roots" })).focus).toEqual(["overview"]);
    expect(parseInterpretation(plan({ focus: ["nonsense", 4] })).focus).toEqual(["overview"]);
    expect(parseInterpretation(plan({ language: "not a language!" })).language).toBe("en");
    expect(parseInterpretation(plan({ language: 42 })).language).toBe("en");
    expect(parseInterpretation(plan({ language: "HY" })).language).toBe("hy");
  });

  it("honours every focus value", () => {
    for (const focus of FOCUS_VALUES) {
      expect(parseInterpretation(plan({ focus: [focus] })).focus).toEqual([focus]);
    }
  });

  it("rejects malformed results with a user-safe error", () => {
    for (const bad of [null, "text", [], 3, {}, plan({ functions: "x" }), plan({ functions: [4] })]) {
      const error = expectModelError(() => parseInterpretation(bad));
      expect(error.kind).toBe("invalid_plan");
      expect(error.userMessage).toBeTruthy();
      // Internal details must not be used as the user-facing message.
      expect(error.userMessage).not.toContain("{");
    }
  });

  it("rejects expressions MathViz cannot parse", () => {
    for (const expression of ["x +", "x = y", "foo(x)", "1; 2", "x > 1"]) {
      const error = expectModelError(() => parseInterpretation(plan({ functions: [expression] })));
      expect(error.kind).toBe("invalid_plan");
    }
  });

  it("accepts at most 8 functions", () => {
    const eight = Array.from({ length: 8 }, (_, i) => `x + ${i}`);
    expect(parseInterpretation(plan({ functions: eight })).functions).toHaveLength(8);
    const nine = [...eight, "x + 8"];
    const error = expectModelError(() => parseInterpretation(plan({ functions: nine })));
    expect(error.kind).toBe("invalid_plan");
    expect(error.userMessage).toContain("up to 8 functions");
  });

  it("adds the reciprocal trig functions to the accepted syntax", () => {
    const parsed = parseInterpretation(
      plan({ functions: ["tan(x)", "sec(x)", "csc(x)", "cot(x)", "tanh(x)", "sech(x)", "csch(x)", "coth(x)"] }),
    );
    expect(parsed.functions).toHaveLength(8);
  });
});

describe("sanitizeXRange", () => {
  it("falls back to [-10, 10] for missing or non-finite values", () => {
    for (const bad of [undefined, null, "x", {}, { min: 1 }, { min: Number.NaN, max: 2 }, { min: -Infinity, max: 2 }]) {
      expect(sanitizeXRange(bad)).toEqual({ min: -10, max: 10 });
    }
  });

  it("orders reversed endpoints and rounds noisy values", () => {
    expect(sanitizeXRange({ min: 5, max: -5 })).toEqual({ min: -5, max: 5 });
    expect(sanitizeXRange({ min: 0.123456789, max: 9.87654321 })).toEqual({ min: 0.1235, max: 9.8765 });
  });

  it("widens a too-narrow window around its centre", () => {
    const range = sanitizeXRange({ min: 1, max: 1.00001 });
    expect(range.max - range.min).toBeCloseTo(0.1, 6);
    expect((range.min + range.max) / 2).toBeCloseTo(1.000005, 4);
  });

  it("narrows a too-wide window around its centre", () => {
    const range = sanitizeXRange({ min: -1000, max: 1000 });
    expect(range.max - range.min).toBeCloseTo(200, 6);
    expect((range.min + range.max) / 2).toBeCloseTo(0, 6);
  });

  it("keeps windows inside the absolute bounds", () => {
    const high = sanitizeXRange({ min: 9990, max: 12000 });
    expect(high.max).toBe(10_000);
    expect(high.min).toBeGreaterThanOrEqual(-10_000);
    expect(high.max - high.min).toBeCloseTo(200, 6);

    const low = sanitizeXRange({ min: -12000, max: -9990 });
    expect(low.min).toBe(-10_000);
    expect(low.max - low.min).toBeCloseTo(200, 6);
  });

  it("falls back to the default when a collapsed range cannot be fixed", () => {
    // Way outside the bounds and zero-width: after clamping/expanding the
    // result is still a valid window, never min >= max.
    const range = sanitizeXRange({ min: 50_000, max: 50_000 });
    expect(range.max).toBeGreaterThan(range.min);
    expect(range.max).toBeLessThanOrEqual(10_000);
    expect(range.min).toBeGreaterThanOrEqual(-10_000);
  });
});

describe("parseExplanation", () => {
  it("returns trimmed explanation text", () => {
    expect(parseExplanation({ explanation: "  Hello (1, 0).  " })).toBe("Hello (1, 0).");
  });

  it("rejects missing, empty or oversized explanations", () => {
    for (const bad of [null, {}, { explanation: 3 }, { explanation: "   " }, { explanation: "x".repeat(4001) }]) {
      const error = expectModelError(() => parseExplanation(bad));
      expect(error.kind).toBe("invalid_output");
    }
  });
});

describe("JSON schemas", () => {
  function checkObjectSchema(schema: Record<string, unknown>) {
    expect(schema.type).toBe("object");
    expect(schema.additionalProperties).toBe(false);
    const properties = schema.properties as Record<string, unknown>;
    expect(schema.required).toEqual(Object.keys(properties));
  }

  it("follows the structured-output schema rules (all required, no extra keys)", () => {
    checkObjectSchema(INTERPRET_SCHEMA);
    const props = INTERPRET_SCHEMA.properties as Record<string, Record<string, unknown>>;
    expect(props.functions.type).toBe("array");
    expect((props.functions.items as Record<string, unknown>).type).toBe("string");
    checkObjectSchema(props.xRange);
    expect(props.focus.items).toEqual({ type: "string", enum: [...FOCUS_VALUES] });
    expect(props.language.type).toBe("string");

    checkObjectSchema(EXPLANATION_SCHEMA);
    const explanationProps = EXPLANATION_SCHEMA.properties as Record<string, Record<string, unknown>>;
    expect(explanationProps.explanation.type).toBe("string");
  });

  it("uses supported schema keywords only", () => {
    const allowed = new Set([
      "type",
      "description",
      "properties",
      "required",
      "additionalProperties",
      "items",
      "enum",
    ]);
    const walk = (node: unknown) => {
      if (typeof node !== "object" || node === null) return;
      for (const [key, value] of Object.entries(node)) {
        if (key === "enum") continue;
        expect(allowed.has(key), `unexpected schema keyword: ${key}`).toBe(true);
        if (key === "properties") {
          for (const child of Object.values(value as Record<string, unknown>)) {
            walk(child);
          }
        } else if (key === "items") {
          walk(value);
        }
      }
    };
    walk(INTERPRET_SCHEMA);
    walk(EXPLANATION_SCHEMA);
  });
});

describe("prompts and analysis summary", () => {
  it("tells the interpretation model not to compute values itself", () => {
    expect(INTERPRET_SYSTEM_PROMPT).toMatch(/Do NOT compute roots, extrema, intersections or derivatives/i);
    expect(INTERPRET_SYSTEM_PROMPT).toMatch(/return the ORIGINAL function/i);
    expect(INTERPRET_SYSTEM_PROMPT).toContain("BCP 47");
    expect(INTERPRET_SYSTEM_PROMPT).toContain('"hy" for Armenian');
  });

  it("tells the explanation model to use only computed values and the reply language", () => {
    expect(EXPLANATION_SYSTEM_PROMPT).toMatch(/computed analysis is the only source of numbers/i);
    expect(EXPLANATION_SYSTEM_PROMPT).toMatch(/Write ONLY in the reply language/i);
    expect(EXPLANATION_SYSTEM_PROMPT).toMatch(/Plain text only/i);
  });

  it("rounds analysis values to six significant digits for the prompt", () => {
    const analysis = analyzeFunctions(["sin(x)"], { min: -Math.PI, max: Math.PI });
    const summary = summarizeAnalysis(analysis);
    expect(summary.window).toEqual({ from: -3.14159, to: 3.14159 });
    const roots = summary.functions[0].roots;
    expect(roots).toEqual([
      { x: -3.14159, y: 0 },
      { x: 0, y: 0 },
      { x: 3.14159, y: 0 },
    ]);
    const maxima = summary.functions[0].extrema.find((p) => p.kind === "maximum");
    expect(maxima).toEqual({ kind: "maximum", x: 1.5708, y: 1 });
  });

  it("lists functions, focus, language and no-secret content in the explanation prompt", () => {
    const analysis = analyzeFunctions(["x^2", "2x"], { min: -5, max: 5 });
    const prompt = buildExplanationPrompt({
      request: "where do they meet?",
      plan: {
        functions: ["x^2", "2x"],
        xRange: { min: -5, max: 5 },
        focus: ["intersections"],
        language: "en",
      },
      analysis,
    });
    expect(prompt).toContain("f1(x) = x^2\nf2(x) = 2x");
    expect(prompt).toContain("FOCUS: intersections");
    expect(prompt).toContain('"intersections":[{"functions":["f1","f2"],"x":0,"y":0},{"functions":["f1","f2"],"x":2,"y":4}]');
    expect(prompt).toContain('"derivative":"2 * x"');

    // Functions without a closed-form derivative are reported as null.
    const floorPrompt = buildExplanationPrompt({
      request: "plot floor(x)",
      plan: {
        functions: ["floor(x)"],
        xRange: { min: -2, max: 2 },
        focus: ["graph"],
        language: "en",
      },
      analysis: analyzeFunctions(["floor(x)"], { min: -2, max: 2 }),
    });
    expect(floorPrompt).toContain('"derivative":null');
  });
});
