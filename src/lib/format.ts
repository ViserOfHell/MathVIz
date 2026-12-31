/** Formats a number for on-screen readouts (coordinates, tooltips). */
export function formatNumber(value: number, digits = 3): string {
  if (Number.isNaN(value)) return "undefined";
  if (!Number.isFinite(value)) return value > 0 ? "∞" : "−∞";
  if (value === 0 || Object.is(value, -0)) return "0";

  const abs = Math.abs(value);
  if (abs >= 1_000_000 || abs < 0.0001) {
    return value
      .toExponential(2)
      .replace("e+", "e")
      .replace(/e(-?)0*(\d+)/, "e$1$2");
  }

  const rounded = Number(value.toFixed(digits));
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

/** Formats a coordinate pair like "(1, 0)" for readouts and labels. */
export function formatPoint(x: number, y: number, digits = 3): string {
  return `(${formatNumber(x, digits)}, ${formatNumber(y, digits)})`;
}
