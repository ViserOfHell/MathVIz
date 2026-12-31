import type { AnalysisResult } from "./analysis";

/** Maximum length of a natural-language request (characters). */
export const MAX_PROMPT_LENGTH = 500;

/** Bounds for the x-window returned by the interpreter. */
export const MIN_XRANGE_WIDTH = 0.1;
export const MAX_XRANGE_WIDTH = 200;
export const MAX_XRANGE_ABS = 10_000;

/** Things a natural-language request can ask MathViz to focus on. */
export const FOCUS_VALUES = [
  "graph",
  "overview",
  "roots",
  "extrema",
  "intersections",
  "derivative",
] as const;
export type Focus = (typeof FOCUS_VALUES)[number];

export interface XRange {
  min: number;
  max: number;
}

/**
 * Successful response from `POST /api/interpret`.
 *
 * `functions`, `xRange` and `explanation` are the user-facing result of the
 * two Claude calls; `analysis` is produced entirely by MathViz' own code from
 * the validated functions and is what the explanation is written from.
 */
export interface InterpretSuccess {
  functions: string[];
  xRange: XRange;
  focus: Focus[];
  language: string;
  explanation: string;
  analysis: AnalysisResult;
}

export interface ApiErrorPayload {
  error: {
    code: string;
    message: string;
    retryAfterSeconds?: number;
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isPoint(value: unknown): boolean {
  return isRecord(value) && isFiniteNumber(value.x) && isFiniteNumber(value.y);
}

function isDerivative(value: unknown): boolean {
  if (value === null) return true;
  return (
    isRecord(value) &&
    typeof value.expression === "string" &&
    typeof value.latex === "string"
  );
}

function isFunctionAnalysis(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.expression === "string" &&
    typeof value.latex === "string" &&
    isDerivative(value.derivative) &&
    Array.isArray(value.roots) &&
    value.roots.every(isPoint) &&
    Array.isArray(value.extrema) &&
    value.extrema.every(
      (point) =>
        isPoint(point) &&
        isRecord(point) &&
        (point.kind === "minimum" || point.kind === "maximum"),
    )
  );
}

function isIntersection(value: unknown): boolean {
  return (
    isRecord(value) &&
    isFiniteNumber(value.x) &&
    isFiniteNumber(value.y) &&
    Number.isInteger(value.a) &&
    Number.isInteger(value.b) &&
    (value.a as number) >= 0 &&
    (value.b as number) >= 0
  );
}

function isAnalysisResult(value: unknown): value is AnalysisResult {
  return (
    isRecord(value) &&
    isRecord(value.domain) &&
    isFiniteNumber(value.domain.min) &&
    isFiniteNumber(value.domain.max) &&
    Array.isArray(value.functions) &&
    value.functions.every(isFunctionAnalysis) &&
    Array.isArray(value.intersections) &&
    value.intersections.every(isIntersection)
  );
}

export function isFocus(value: unknown): value is Focus {
  return typeof value === "string" && (FOCUS_VALUES as readonly string[]).includes(value);
}

/** Runtime guard for the JSON returned by the interpret endpoint. */
export function isInterpretSuccess(value: unknown): value is InterpretSuccess {
  if (!isRecord(value)) return false;
  return (
    Array.isArray(value.functions) &&
    value.functions.length > 0 &&
    value.functions.every((item) => typeof item === "string") &&
    isRecord(value.xRange) &&
    isFiniteNumber(value.xRange.min) &&
    isFiniteNumber(value.xRange.max) &&
    value.xRange.max > value.xRange.min &&
    Array.isArray(value.focus) &&
    value.focus.length > 0 &&
    value.focus.every(isFocus) &&
    typeof value.language === "string" &&
    typeof value.explanation === "string" &&
    value.explanation.trim() !== "" &&
    isAnalysisResult(value.analysis) &&
    value.analysis.functions.length === value.functions.length
  );
}

/** Extracts the friendly message from an API error payload, if present. */
export function readApiErrorMessage(payload: unknown): string | null {
  if (!isRecord(payload) || !isRecord(payload.error)) return null;
  const message = payload.error.message;
  return typeof message === "string" && message.trim() !== "" ? message : null;
}

/** Returns a well-formed BCP 47 tag for the `lang` attribute, or undefined. */
export function htmlLang(language: string): string | undefined {
  const tag = language.trim();
  return /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(tag) ? tag : undefined;
}
