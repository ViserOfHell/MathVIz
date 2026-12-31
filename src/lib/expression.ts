import { all, create, type MathNode } from "mathjs/number";

/**
 * A number-only mathjs instance.
 *
 * Expressions are parsed into mathjs' own expression tree and compiled with
 * mathjs. User input is never handed to the JavaScript engine (no `eval`,
 * no `Function` constructor) — only whitelisted mathjs nodes are allowed.
 */
const math = create(all);

/**
 * mathjs' node constructors are present on the instance at runtime, but not
 * part of its public `MathJsInstance` TypeScript surface.
 */
interface MathNodeConstructors {
  FunctionNode: new (fn: MathNode, args: MathNode[]) => MathNode;
  SymbolNode: new (name: string) => MathNode;
  ConstantNode: new (value: number) => MathNode;
}
const nodeCtors = math as unknown as MathNodeConstructors;

export const MAX_EXPRESSION_LENGTH = 400;

/** Functions of x that are allowed inside an expression. */
export const SUPPORTED_FUNCTIONS = [
  "sin",
  "cos",
  "tan",
  "sec",
  "csc",
  "cot",
  "asin",
  "acos",
  "atan",
  "atan2",
  "sinh",
  "cosh",
  "tanh",
  "sech",
  "csch",
  "coth",
  "asinh",
  "acosh",
  "atanh",
  "sqrt",
  "cbrt",
  "abs",
  "exp",
  "log",
  "log2",
  "log10",
  "ln",
  "floor",
  "ceil",
  "round",
  "sign",
  "min",
  "max",
  "pow",
  "mod",
  "nthRoot",
] as const;

/** Named constants that may appear in an expression (besides `x`). */
export const SUPPORTED_CONSTANTS = ["pi", "e", "tau", "phi"] as const;

const FUNCTION_NAMES: ReadonlySet<string> = new Set(SUPPORTED_FUNCTIONS);
const SYMBOL_NAMES: ReadonlySet<string> = new Set<string>(["x", ...SUPPORTED_CONSTANTS]);

/** mathjs operator implementations that are allowed in the tree. */
const OPERATOR_FNS: ReadonlySet<string> = new Set([
  "add",
  "subtract",
  "multiply",
  "divide",
  "pow",
  "mod",
  "unaryMinus",
  "unaryPlus",
  "factorial",
]);

const SUPERSCRIPT_DIGITS: Record<string, string> = {
  "⁰": "0",
  "¹": "1",
  "²": "2",
  "³": "3",
  "⁴": "4",
  "⁵": "5",
  "⁶": "6",
  "⁷": "7",
  "⁸": "8",
  "⁹": "9",
};

export type ParseResult =
  | { status: "empty" }
  | { status: "error"; message: string }
  | {
      status: "ok";
      /** The expression after cleanup, e.g. `x^2 - 4x + 3` for `y = x^2 - 4x + 3`. */
      normalized: string;
      /** KaTeX-ready LaTeX for just the right-hand side. */
      latex: string;
      /** Evaluates the expression at a real x. Returns NaN when undefined. */
      evaluate: (x: number) => number;
    };

/**
 * Cleans up raw user input before it is handed to mathjs.
 *
 * - trims whitespace and normalizes unicode operators (×, ÷, −, π, √, ², …)
 * - strips an optional `y =` or `f(x) =` prefix
 * - converts `|…|` to `abs(…)`
 * - rewrites `x(…)` to `x*(…)` (mathjs would read it as a function call)
 */
export function normalizeExpression(input: string): string {
  let text = input.replace(/\u00a0/g, " ").trim();
  if (!text) return "";

  text = text
    .replace(/[−–—]/g, "-")
    .replace(/[×·∙⋅]/g, "*")
    .replace(/÷/g, "/")
    .replace(/π/g, "pi")
    .replace(/√/g, "sqrt")
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (run) =>
      "^" + Array.from(run, (ch) => SUPERSCRIPT_DIGITS[ch] ?? "").join(""),
    );

  // Optional function notation: "y = …" or "f(x) = …".
  text = text.replace(/^\s*(?:y|f\s*\(\s*x\s*\))\s*=\s*/i, "");

  // Simple absolute values: |x - 2| -> abs(x - 2). Nested bars are left alone.
  let previous: string;
  let rounds = 0;
  do {
    previous = text;
    text = text.replace(/\|([^|]+)\|/g, "abs($1)");
    rounds += 1;
  } while (text !== previous && rounds < 8);

  // mathjs parses `x(…)` as a function call; x is always a variable here.
  let rewritten: string;
  do {
    rewritten = text;
    text = text.replace(/(^|[^A-Za-z_.])x\s*\(/g, "$1x*(");
  } while (text !== rewritten);

  return text.trim();
}

/** Turns mathjs' LaTeX into slightly tidier KaTeX input. */
function cleanLatex(tex: string): string {
  return tex
    .replace(/\\mathrm\{ln\}/g, "\\ln")
    .replace(/~\s*/g, "\\,")
    // Tighten single-letter groups without removing braces: `\sqrt{ x}` must
    // never become `\sqrtx`, which is an unknown control sequence.
    .replace(/\{\s*([A-Za-z])\s*\}/g, "{$1}");
}

function fail(message: string): ParseResult {
  return { status: "error", message };
}

/** Walks the mathjs tree and rejects anything outside the whitelist. */
function validateAst(root: MathNode): string | null {
  let problem: string | null = null;

  root.traverse((node, path, parent) => {
    if (problem) return;

    // The function name inside `sin(x)` is a SymbolNode too; it is checked
    // (and whitelisted) on its FunctionNode instead.
    if (parent?.type === "FunctionNode" && path === "fn") return;

    switch (node.type) {
      case "ConstantNode": {
        const value = (node as unknown as { value: unknown }).value;
        if (typeof value !== "number" || !Number.isFinite(value)) {
          problem = "Only real numbers are allowed in the expression.";
        }
        break;
      }

      case "SymbolNode": {
        const name = String((node as unknown as { name: string }).name);
        if (SYMBOL_NAMES.has(name)) break;

        if (FUNCTION_NAMES.has(name)) {
          problem = `"${name}" is a function — write it with parentheses, like ${name}(x).`;
        } else {
          problem = `Unknown symbol "${name}". Use x as the variable; constants like pi and e are allowed.`;
        }
        break;
      }

      case "OperatorNode": {
        const fn = String((node as unknown as { fn: string }).fn);
        const op = String((node as unknown as { op: string }).op);
        if (!OPERATOR_FNS.has(fn)) {
          problem = `The operator "${op}" isn't supported here. Use +, -, *, /, ^ or !.`;
        }
        break;
      }

      case "FunctionNode": {
        const fn = (node as unknown as { fn?: { type?: string; name?: string } }).fn;
        const name = fn?.type === "SymbolNode" ? String(fn.name) : null;

        if (!name) {
          problem = "Only standard functions like sin(x) or sqrt(x) are supported.";
        } else if (name === "x") {
          problem = "x is a variable, not a function. Use x*(…) or x^n for powers.";
        } else if (!FUNCTION_NAMES.has(name)) {
          problem = `Unknown function "${name}". Try sin, cos, tan, log, ln, sqrt, abs, exp, floor or round.`;
        }
        break;
      }

      case "ParenthesisNode":
        break;

      case "AssignmentNode":
      case "FunctionAssignmentNode":
        problem = "Assignments aren't supported. Enter just the expression in x, like x^2 + 1.";
        break;

      default:
        problem = "This expression isn't supported. Use arithmetic (+, -, *, /, ^) and standard functions of x.";
    }
  });

  return problem;
}

/** Converts a mathjs syntax error into a short, friendly sentence. */
function describeSyntaxError(error: unknown, expression: string): string {
  const raw = error instanceof Error ? error.message : String(error);
  const clean = raw.replace(/\s*\(char \d+\)\s*$/, "").trim();
  const charMatch = raw.match(/\(char (\d+)\)/);
  const position = charMatch ? Number(charMatch[1]) : null;
  const near =
    position !== null && position > 0
      ? expression.slice(Math.max(0, position - 1), position + 9).trim()
      : "";

  if (/Unexpected end of expression/i.test(clean)) {
    return 'The expression is incomplete — something is missing at the end. Check for a dangling operator (like "x +") or an unclosed "(".';
  }

  if (/Parenthesis \) expected/i.test(clean)) {
    return 'Missing a closing parenthesis ")".';
  }

  if (/^Value expected/i.test(clean)) {
    return near
      ? `A value is missing before "${near}". Check for a dangling operator or an empty pair of parentheses.`
      : "A value is missing. Check for a dangling operator or an empty pair of parentheses.";
  }

  if (/^Unexpected operator/i.test(clean)) {
    const operator = clean.replace(/^Unexpected operator\s+/i, "").trim();
    return `Unexpected "${operator}"${near ? ` near "${near}"` : ""}. Check the symbols around it.`;
  }

  const partMatch = clean.match(/^(?:Unexpected part|Syntax error in part)\s+"(.+?)"/i);
  if (partMatch) {
    return `Can't understand "${partMatch[1]}"${near ? ` near "${near}"` : ""}. Check for typos, or a missing operator like "*".`;
  }

  if (/Unexpected type of argument/i.test(clean)) {
    return "Some values in this expression don't work together. Check how the operators and functions are combined.";
  }

  return "Invalid expression. Check the syntax and try again.";
}

/**
 * Parses, validates and compiles a user expression.
 *
 * The returned evaluator is a plain function of x; it never throws and returns
 * NaN wherever the expression is undefined (domain errors, poles, etc.).
 */
export function parseExpression(input: string): ParseResult {
  if (input.trim() === "") return { status: "empty" };

  if (input.length > MAX_EXPRESSION_LENGTH) {
    return fail(`That expression is too long. Keep it under ${MAX_EXPRESSION_LENGTH} characters.`);
  }

  const normalized = normalizeExpression(input);
  if (!normalized) {
    return fail("Missing expression after '='. Try something like y = x^2 + 1.");
  }

  const bars = (normalized.match(/\|/g) ?? []).length;
  if (bars % 2 === 1) {
    return fail("Unclosed absolute value bar '|'. Make sure every '|' has a matching pair.");
  }

  let node: MathNode;
  try {
    node = math.parse(normalized);
  } catch (error) {
    return fail(describeSyntaxError(error, normalized));
  }

  const problem = validateAst(node);
  if (problem) return fail(problem);

  try {
    const compiled = node.compile();
    const evaluate = (x: number): number => {
      if (typeof x !== "number" || !Number.isFinite(x)) return Number.NaN;
      try {
        // `ln` is not a built-in mathjs function, so it is supplied explicitly.
        const value: unknown = compiled.evaluate({ x, ln: Math.log });
        return typeof value === "number" ? value : Number.NaN;
      } catch {
        return Number.NaN;
      }
    };

    return {
      status: "ok",
      normalized,
      latex: cleanLatex(node.toTex()),
      evaluate,
    };
  } catch (error) {
    return fail(describeSyntaxError(error, normalized));
  }
}

/** A derivative produced by mathjs and then re-validated by our own parser. */
export interface SymbolicDerivative {
  normalized: string;
  latex: string;
  evaluate: (x: number) => number;
}

/**
 * Rewrites the few functions whose mathjs spelling differs from the one its
 * derivative engine understands (`ln`, `log2`, `log10`).
 */
function prepareForDerivative(root: MathNode): MathNode {
  return root.transform((node) => {
    if (node.type !== "FunctionNode") return node;
    const call = node as unknown as { fn?: { type?: string; name?: string }; args?: MathNode[] };
    const name = call.fn?.type === "SymbolNode" ? call.fn.name : undefined;
    const args = call.args ?? [];

    if (name === "ln" && args.length === 1) {
      return new nodeCtors.FunctionNode(new nodeCtors.SymbolNode("log"), args);
    }
    if ((name === "log2" || name === "log10") && args.length === 1) {
      return new nodeCtors.FunctionNode(new nodeCtors.SymbolNode("log"), [
        args[0],
        new nodeCtors.ConstantNode(name === "log2" ? 2 : 10),
      ]);
    }
    return node;
  });
}

/**
 * Computes the symbolic derivative of a MathViz expression with mathjs.
 *
 * mathjs only manipulates its own syntax tree here — nothing is evaluated as
 * JavaScript. The resulting expression is then run through `parseExpression`,
 * so it must satisfy the same AST whitelist as any user-typed formula before
 * it can be evaluated, plotted or typeset. Returns `null` when a closed-form
 * derivative isn't available (e.g. `floor`, `min`, `mod`).
 */
export function symbolicDerivative(input: string): SymbolicDerivative | null {
  const parsed = parseExpression(input);
  if (parsed.status !== "ok") return null;

  try {
    const root = math.parse(parsed.normalized);
    const derivative = math.derivative(prepareForDerivative(root), "x");
    const text = derivative.toString();
    if (!text) return null;

    const result = parseExpression(text);
    if (result.status !== "ok") return null;

    return {
      normalized: result.normalized,
      latex: result.latex,
      evaluate: result.evaluate,
    };
  } catch {
    return null;
  }
}
