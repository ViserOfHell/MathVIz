import {
  parseExpression,
  symbolicDerivative,
  type ParseResult,
} from "./expression";
import type { XRange } from "./interpret";

/**
 * Numerical analysis of the plotted functions.
 *
 * Everything in this file is plain code: roots, extrema, intersections and
 * derivatives are computed from the same validated evaluators the graph uses.
 * The language model never supplies (and never sees before this runs) any of
 * these values.
 */

export interface AnalysisRoot {
  x: number;
  y: number;
}

export interface AnalysisExtremum {
  x: number;
  y: number;
  kind: "minimum" | "maximum";
}

export interface AnalysisDerivative {
  /** Normalized MathViz expression for the first derivative. */
  expression: string;
  latex: string;
}

export interface AnalysisFunction {
  expression: string;
  latex: string;
  /** Closed-form derivative, or null when only a numeric derivative exists. */
  derivative: AnalysisDerivative | null;
  roots: AnalysisRoot[];
  extrema: AnalysisExtremum[];
}

export interface AnalysisIntersection {
  x: number;
  y: number;
  /** Indices into `AnalysisResult.functions`. */
  a: number;
  b: number;
}

export interface AnalysisResult {
  domain: XRange;
  functions: AnalysisFunction[];
  intersections: AnalysisIntersection[];
}

type Evaluator = (x: number) => number;
type OkParse = Extract<ParseResult, { status: "ok" }>;

interface Samples {
  a: number;
  b: number;
  n: number;
  h: number;
  xs: Float64Array;
  /** Function values; non-finite values are stored as NaN. */
  ys: Float64Array;
}

const MIN_SAMPLES = 2048;
const MAX_SAMPLES = 8192;
const SAMPLES_PER_UNIT = 200;

const MAX_ROOTS_PER_FUNCTION = 50;
const MAX_EXTREMA_PER_FUNCTION = 30;
const MAX_INTERSECTIONS_PER_PAIR = 30;
const MAX_INTERSECTIONS = 80;

const BISECTION_ITERATIONS = 100;
const GOLDEN_ITERATIONS = 90;
/** How many undefined derivative samples a sign change may bridge (cusp/pole). */
const BRIDGE_GAP = 4;

function sampleCount(width: number): number {
  return Math.max(
    MIN_SAMPLES,
    Math.min(MAX_SAMPLES, Math.round(width * SAMPLES_PER_UNIT)),
  );
}

function wrap(evaluate: Evaluator): Evaluator {
  return (x) => {
    const value = evaluate(x);
    return Number.isFinite(value) ? value : Number.NaN;
  };
}

function sampleGrid(evaluate: Evaluator, a: number, b: number, n: number): Samples {
  const xs = new Float64Array(n + 1);
  const ys = new Float64Array(n + 1);
  const h = (b - a) / n;
  for (let i = 0; i <= n; i += 1) {
    const x = i === n ? b : a + i * h;
    xs[i] = x;
    const y = evaluate(x);
    ys[i] = Number.isFinite(y) ? y : Number.NaN;
  }
  return { a, b, n, h, xs, ys };
}

/** Golden-section minimisation of |g| on a bracket where g is finite. */
function goldenMinAbs(g: Evaluator, lo: number, hi: number): number {
  const ratio = (Math.sqrt(5) - 1) / 2;
  const absAt = (x: number): number => {
    const value = g(x);
    return Number.isFinite(value) ? Math.abs(value) : Number.POSITIVE_INFINITY;
  };

  let a = lo;
  let b = hi;
  let c = b - ratio * (b - a);
  let d = a + ratio * (b - a);
  let fc = absAt(c);
  let fd = absAt(d);

  for (let i = 0; i < GOLDEN_ITERATIONS; i += 1) {
    if (b - a <= 1e-14 * Math.max(1, Math.abs(a), Math.abs(b))) break;
    if (fc <= fd) {
      b = d;
      d = c;
      fd = fc;
      c = b - ratio * (b - a);
      fc = absAt(c);
    } else {
      a = c;
      c = d;
      fc = fd;
      d = a + ratio * (b - a);
      fd = absAt(d);
    }
  }

  if (!Number.isFinite(fc) && !Number.isFinite(fd)) return Number.NaN;
  if (!Number.isFinite(fc)) return d;
  if (!Number.isFinite(fd)) return c;
  return fc <= fd ? c : d;
}

/**
 * Bisects a sign-changing bracket for a root. Returns null when the bracket
 * actually hides a pole or jump discontinuity (the value near the bracket's
 * limit point never becomes small relative to the bracket endpoints).
 */
function bisectRoot(
  g: Evaluator,
  lo: number,
  hi: number,
  ylo: number,
  yhi: number,
): number | null {
  const scale = Math.max(Math.abs(ylo), Math.abs(yhi), 1e-300);
  let a = lo;
  let b = hi;
  let fa = ylo;

  for (let i = 0; i < BISECTION_ITERATIONS; i += 1) {
    const mid = a + (b - a) / 2;
    if (mid === a || mid === b) break;
    const fm = g(mid);
    if (!Number.isFinite(fm)) return null;
    if (fm === 0) return mid;
    if (fa < 0 !== fm < 0) {
      b = mid;
    } else {
      a = mid;
      fa = fm;
    }
  }

  const root = a + (b - a) / 2;
  const value = g(root);
  if (!Number.isFinite(value)) return null;
  return Math.abs(value) <= 1e-7 * scale ? root : null;
}

/** Narrows a domain edge between an undefined and a defined sample. */
function refineDomainEdge(
  g: Evaluator,
  undefinedAt: number,
  definedAt: number,
): number | null {
  let outside = undefinedAt;
  let inside = definedAt;
  if (!Number.isFinite(g(inside))) return null;

  for (let i = 0; i < BISECTION_ITERATIONS; i += 1) {
    const mid = outside + (inside - outside) / 2;
    if (mid === outside || mid === inside) break;
    if (Number.isFinite(g(mid))) {
      inside = mid;
    } else {
      outside = mid;
    }
  }
  return inside;
}

function clampTo(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

function dedupeSorted(
  values: number[],
  tolerance: number,
  lo: number,
  hi: number,
  limit: number,
): number[] {
  const sorted = values
    .filter((value) => Number.isFinite(value))
    .map((value) => clampTo(value, lo, hi))
    .sort((p, q) => p - q);

  const merged: number[] = [];
  for (const value of sorted) {
    const last = merged[merged.length - 1];
    if (last === undefined || value - last > tolerance) {
      merged.push(value);
    } else {
      merged[merged.length - 1] = (last + value) / 2;
    }
  }
  return merged.slice(0, limit);
}

/**
 * Finds roots of `g` on the sampled grid:
 * 1. sign changes → bisection,
 * 2. tangencies (even multiplicity, e.g. `(x - 1)^2`) → local minima of |g|,
 * 3. roots at the edge of the function's domain (e.g. `sqrt(x)` at 0).
 *
 * Poles and jump discontinuities are explicitly rejected.
 */
function findRoots(
  g: Evaluator,
  xs: Float64Array,
  ys: Float64Array,
  n: number,
  limit: number,
): number[] {
  const a = xs[0];
  const b = xs[n];

  let anyNonZero = false;
  for (let i = 0; i <= n; i += 1) {
    if (Number.isFinite(ys[i]) && ys[i] !== 0) {
      anyNonZero = true;
      break;
    }
  }
  // A function that is zero at every defined sample has no isolated roots.
  if (!anyNonZero) return [];

  const raw: number[] = [];
  const tolerance = 1e-7 * Math.max(1, b - a);

  // 1. Endpoints: exact zeros, or numerically tiny values at a root (e.g. sin(pi)).
  const isEndpointRoot = (y0: number, y1: number): boolean => {
    if (!Number.isFinite(y0)) return false;
    if (y0 === 0) return true;
    if (!Number.isFinite(y1)) return false;
    return Math.abs(y0) <= 1e-11 * Math.abs(y1 - y0);
  };
  if (isEndpointRoot(ys[0], ys[1])) raw.push(a);
  if (isEndpointRoot(ys[n], ys[n - 1])) raw.push(b);

  // 2. Samples that are exactly zero and isolated (neighbours are non-zero).
  // This catches roots like cbrt(x) that land on a grid point: there is no
  // sign change across a zero sample, and |cbrt(x)| converges too slowly for
  // the valley refinement below. Zero plateaus (floor) are skipped.
  for (let i = 1; i < n; i += 1) {
    if (ys[i] !== 0) continue;
    const left = ys[i - 1];
    const right = ys[i + 1];
    if (
      Number.isFinite(left) &&
      Number.isFinite(right) &&
      left !== 0 &&
      right !== 0
    ) {
      raw.push(xs[i]);
    }
  }

  // 3. Sign changes.
  for (let i = 0; i < n; i += 1) {
    const yl = ys[i];
    const yr = ys[i + 1];
    if (!Number.isFinite(yl) || !Number.isFinite(yr)) continue;
    if ((yl < 0 && yr > 0) || (yl > 0 && yr < 0)) {
      const root = bisectRoot(g, xs[i], xs[i + 1], yl, yr);
      if (root !== null) raw.push(root);
    }
  }

  // 4. Even-multiplicity roots: valleys of |g| that reach (numerically) zero.
  for (let i = 1; i < n; i += 1) {
    const yPrev = ys[i - 1];
    const yCur = ys[i];
    const yNext = ys[i + 1];
    if (
      !Number.isFinite(yPrev) ||
      !Number.isFinite(yCur) ||
      !Number.isFinite(yNext)
    ) {
      continue;
    }

    const gPrev = Math.abs(yPrev);
    const gCur = Math.abs(yCur);
    const gNext = Math.abs(yNext);
    // Zero plateaus (floor, round, …) are not isolated roots.
    if (gPrev === 0 || gNext === 0) continue;
    if (!(gCur <= gPrev && gCur <= gNext && (gCur < gPrev || gCur < gNext))) {
      continue;
    }
    const scale = Math.max(gPrev, gNext);
    if (gCur > 0.75 * scale) continue; // not a promising valley

    const candidate = goldenMinAbs(g, xs[i - 1], xs[i + 1]);
    if (!Number.isFinite(candidate)) continue;
    const value = g(candidate);
    if (!Number.isFinite(value)) continue;
    if (Math.abs(value) <= 1e-10 * scale) raw.push(candidate);
  }

  // 5. Roots sitting exactly at a boundary of the function's domain.
  for (let i = 1; i < n; i += 1) {
    const leftFinite = Number.isFinite(ys[i - 1]);
    const rightFinite = Number.isFinite(ys[i]);
    if (leftFinite === rightFinite) continue;

    const undefinedAt = leftFinite ? xs[i] : xs[i - 1];
    const definedAt = leftFinite ? xs[i - 1] : xs[i];
    const edge = refineDomainEdge(g, undefinedAt, definedAt);
    if (edge === null) continue;

    const value = g(edge);
    const sample = leftFinite ? ys[i - 1] : ys[i];
    if (!Number.isFinite(value) || !Number.isFinite(sample)) continue;
    if (Math.abs(value) <= 1e-5 * Math.max(Math.abs(sample), 1e-12)) {
      raw.push(edge);
    }
  }

  return dedupeSorted(raw, tolerance, a, b, limit);
}

function numericDerivative(f: Evaluator): Evaluator {
  return (x) => {
    const h = 1e-6 * Math.max(1, Math.abs(x));
    const plus = f(x + h);
    const minus = f(x - h);
    if (!Number.isFinite(plus) || !Number.isFinite(minus)) return Number.NaN;
    const value = (plus - minus) / (2 * h);
    return Number.isFinite(value) ? value : Number.NaN;
  };
}

/**
 * Picks the derivative used for analysis: mathjs' closed-form derivative when
 * it is valid over the sampled domain, otherwise a central finite difference.
 */
function buildDerivative(
  parsed: OkParse,
  f: Evaluator,
  samples: Samples,
): { info: AnalysisDerivative | null; evaluate: Evaluator } {
  const numeric = wrap(numericDerivative(f));
  const symbolic = symbolicDerivative(parsed.normalized);
  if (!symbolic) return { info: null, evaluate: numeric };

  let definedSamples = 0;
  let badSamples = 0;
  for (let i = 0; i <= samples.n; i += 1) {
    if (!Number.isFinite(samples.ys[i])) continue;
    definedSamples += 1;
    if (!Number.isFinite(symbolic.evaluate(samples.xs[i]))) badSamples += 1;
  }

  // Some mathjs derivatives (e.g. cbrt) use fractional powers that become NaN
  // for negative x even though the function is defined there. Fall back to a
  // numeric derivative (and don't show a misleading closed form) in that case.
  if (definedSamples === 0 || badSamples / definedSamples > 0.05) {
    return { info: null, evaluate: numeric };
  }

  return {
    info: { expression: symbolic.normalized, latex: symbolic.latex },
    evaluate: wrap(symbolic.evaluate),
  };
}

function bisectDerivativeRoot(
  df: Evaluator,
  lo: number,
  hi: number,
  dlo: number,
): number {
  let a = lo;
  let b = hi;
  let fa = dlo;

  for (let i = 0; i < BISECTION_ITERATIONS; i += 1) {
    const mid = a + (b - a) / 2;
    if (mid === a || mid === b) break;
    const fm = df(mid);
    if (!Number.isFinite(fm)) {
      // A cusp (abs) or pole: the candidate is checked against f itself.
      return mid;
    }
    if (fm === 0) return mid;
    if (fa < 0 !== fm < 0) {
      b = mid;
    } else {
      a = mid;
      fa = fm;
    }
  }
  return a + (b - a) / 2;
}

function validateExtremum(
  f: Evaluator,
  x0: number,
  hint: "minimum" | "maximum" | null,
  samples: Samples,
): AnalysisExtremum | null {
  const { a, b, h } = samples;
  if (!Number.isFinite(x0) || !(x0 > a) || !(x0 < b)) return null;

  const f0 = f(x0);
  if (!Number.isFinite(f0)) return null;

  const available = Math.min(x0 - a, b - x0);
  const delta = Math.min(4 * h, available * 0.5);
  if (!(delta > 1e-12 * Math.max(1, b - a))) return null;

  const fL = f(x0 - delta);
  const fR = f(x0 + delta);
  if (!Number.isFinite(fL) || !Number.isFinite(fR)) return null;

  // Reject poles: a pole has a value far larger than its neighbours.
  if (Math.abs(f0) > 8 * Math.max(1, Math.abs(fL), Math.abs(fR))) return null;

  // Probe closer to the candidate to catch holes/poles (e.g. log|x| or 1/x^2)
  // where the outward samples happen to look like a valley or peak.
  const epsilon = Math.min(
    delta,
    Math.max(1e-10 * Math.max(1, Math.abs(x0)), 1e-12 * (b - a)),
  );
  const nearL = f(x0 - epsilon);
  const nearR = f(x0 + epsilon);
  if (!Number.isFinite(nearL) || !Number.isFinite(nearR)) return null;
  if (Math.abs(f0) > 8 * Math.max(1, Math.abs(nearL), Math.abs(nearR))) {
    return null;
  }

  // Both sides must be strictly lower/higher; this also rejects the edge of a
  // jump discontinuity (e.g. floor) where one side is a plateau.
  const isMax = f0 > fL && f0 > fR;
  const isMin = f0 < fL && f0 < fR;
  if (!isMax && !isMin) return null;

  const kind = isMax ? "maximum" : "minimum";
  if (hint && hint !== kind) return null;

  return { x: x0, y: f0, kind };
}

/**
 * Finds local extrema by locating sign changes of f'(x) (and isolated zeros
 * of f'), then validating each candidate against f. Undefined derivative
 * samples (cusps, poles) are bridged for short gaps so `abs(x)` works.
 */
function findExtrema(
  f: Evaluator,
  df: Evaluator,
  samples: Samples,
  limit: number,
): AnalysisExtremum[] {
  const { xs, ys: fys, n } = samples;
  const tolerance = 1e-6 * Math.max(1, samples.b - samples.a);

  const derivativeSamples = new Float64Array(n + 1);
  for (let i = 0; i <= n; i += 1) {
    // Don't let a numeric derivative evaluate outside the function's domain.
    derivativeSamples[i] = Number.isFinite(fys[i]) ? df(xs[i]) : Number.NaN;
  }

  const candidates: {
    x: number;
    hint: "minimum" | "maximum" | null;
  }[] = [];

  let previous = -1;
  for (let i = 0; i <= n; i += 1) {
    const current = derivativeSamples[i];
    if (!Number.isFinite(current)) continue;

    if (previous !== -1 && i - previous - 1 <= BRIDGE_GAP) {
      const prior = derivativeSamples[previous];
      if (prior === 0) {
        candidates.push({ x: xs[previous], hint: null });
      }
      if ((prior < 0 && current > 0) || (prior > 0 && current < 0)) {
        const hint = prior > 0 ? "maximum" : "minimum";
        const x0 = bisectDerivativeRoot(df, xs[previous], xs[i], prior);
        candidates.push({ x: x0, hint });
      }
    }
    previous = i;
  }

  const valid: AnalysisExtremum[] = [];
  for (const candidate of candidates) {
    const point = validateExtremum(
      f,
      candidate.x,
      candidate.hint,
      samples,
    );
    if (point) valid.push(point);
  }

  valid.sort((p, q) => p.x - q.x);
  const merged: AnalysisExtremum[] = [];
  for (const point of valid) {
    const last = merged[merged.length - 1];
    if (last && Math.abs(point.x - last.x) <= tolerance) continue;
    merged.push(point);
  }
  return merged.slice(0, limit);
}

function findIntersections(
  evaluators: Evaluator[],
  sampleSets: Samples[],
  n: number,
  limitPerPair: number,
  limit: number,
  snap: (value: number) => number,
): AnalysisIntersection[] {
  const results: AnalysisIntersection[] = [];

  for (let i = 0; i < evaluators.length; i += 1) {
    for (let j = i + 1; j < evaluators.length; j += 1) {
      const fi = evaluators[i];
      const fj = evaluators[j];
      const ysA = sampleSets[i].ys;
      const ysB = sampleSets[j].ys;
      const xs = sampleSets[i].xs;
      const diffSamples = new Float64Array(n + 1);

      let maxAbsDiff = 0;
      let maxAbsValue = 0;
      for (let k = 0; k <= n; k += 1) {
        const a = ysA[k];
        const b = ysB[k];
        if (!Number.isFinite(a) || !Number.isFinite(b)) {
          diffSamples[k] = Number.NaN;
          continue;
        }
        const difference = a - b;
        diffSamples[k] = difference;
        const abs = Math.abs(difference);
        if (abs > maxAbsDiff) maxAbsDiff = abs;
        const scale = Math.max(Math.abs(a), Math.abs(b));
        if (scale > maxAbsValue) maxAbsValue = scale;
      }

      // Curves that coincide (within floating-point noise) everywhere have no
      // discrete intersection points.
      if (maxAbsDiff <= 1e-12 * Math.max(1, maxAbsValue)) continue;

      const difference: Evaluator = (x) => {
        const a = fi(x);
        const b = fj(x);
        if (!Number.isFinite(a) || !Number.isFinite(b)) return Number.NaN;
        return a - b;
      };

      const roots = findRoots(difference, xs, diffSamples, n, limitPerPair);
      for (const rawX of roots) {
        const x = snap(rawX);
        const y = fi(x);
        if (Number.isFinite(y)) results.push({ x, y, a: i, b: j });
      }
    }
  }

  results.sort((p, q) => p.x - q.x || p.a - q.a || p.b - q.b);
  return results.slice(0, limit);
}

/**
 * Computes roots, extrema, intersections and derivatives for one or more
 * expressions over `xRange`. Pure and deterministic; throws if the range is
 * invalid or an expression doesn't parse.
 */
export function analyzeFunctions(
  expressions: readonly string[],
  xRange: XRange,
): AnalysisResult {
  const { min, max } = xRange;
  if (
    !Number.isFinite(min) ||
    !Number.isFinite(max) ||
    !(max > min) ||
    max - min > 1e6
  ) {
    throw new RangeError("Invalid x range: expected finite min < max.");
  }
  if (expressions.length === 0) {
    throw new RangeError("At least one expression is required.");
  }

  const parsedList: OkParse[] = expressions.map((expression) => {
    const parsed = parseExpression(expression);
    if (parsed.status !== "ok") {
      const reason = parsed.status === "error" ? parsed.message : "empty expression";
      throw new Error(`Cannot analyze "${expression}": ${reason}`);
    }
    return parsed;
  });

  const width = max - min;
  const n = sampleCount(width);
  const sampleSets = parsedList.map((parsed) =>
    sampleGrid(parsed.evaluate, min, max, n),
  );

  // Numerical refinement leaves values like -4.4e-16 where the true answer is
  // exactly 0. Snapping tiny magnitudes keeps coordinates readable and makes
  // the explanation prompt state (0, 0) instead of (7.05e-16, 4.97e-31).
  const snapEps = 1e-9 * Math.max(1, Math.abs(min), Math.abs(max), width);
  const snap = (value: number): number => (Math.abs(value) <= snapEps ? 0 : value);

  const functions: AnalysisFunction[] = parsedList.map((parsed, index) => {
    const samples = sampleSets[index];
    const f = wrap(parsed.evaluate);
    const derivative = buildDerivative(parsed, parsed.evaluate, samples);

    const roots = findRoots(f, samples.xs, samples.ys, n, MAX_ROOTS_PER_FUNCTION)
      .map((x) => ({ x: snap(x), y: 0 }));
    const extrema = findExtrema(
      f,
      derivative.evaluate,
      samples,
      MAX_EXTREMA_PER_FUNCTION,
    ).map((point) => {
      const x = snap(point.x);
      const y = f(x);
      return { ...point, x, y: Number.isFinite(y) ? y : point.y };
    });

    return {
      expression: parsed.normalized,
      latex: parsed.latex,
      derivative: derivative.info,
      roots,
      extrema,
    };
  });

  const intersections = findIntersections(
    parsedList.map((parsed) => wrap(parsed.evaluate)),
    sampleSets,
    n,
    MAX_INTERSECTIONS_PER_PAIR,
    MAX_INTERSECTIONS,
    snap,
  );

  return { domain: { min, max }, functions, intersections };
}
