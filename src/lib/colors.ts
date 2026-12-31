/**
 * Curve colors. They are chosen to stay readable on both the light and the
 * dark plot background (and are passed to function-plot as SVG stroke colors).
 */
export const CURVE_COLORS = [
  "#2563eb", // blue
  "#dc2626", // red
  "#059669", // emerald
  "#d97706", // amber
  "#7c3aed", // violet
  "#0891b2", // cyan
  "#db2777", // pink
  "#65a30d", // lime
] as const;

export const MAX_FUNCTIONS = CURVE_COLORS.length;

/** Returns an rgba() string for a #rrggbb color. */
export function withAlpha(hex: string, alpha: number): string {
  const value = hex.replace("#", "");
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
