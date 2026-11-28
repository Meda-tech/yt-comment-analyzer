/**
 * Chart colours. Validated with the dataviz palette checker (light surface):
 * positive/negative pass lightness, chroma, CVD (ΔE 11.6) and contrast checks.
 * Neutral is a deliberate grey midpoint; it is always shown with a visible
 * label and percentage, never by colour alone.
 */
export const CHART = {
  /** Single-series bars (topics, languages). */
  series: "#0a9384",
  positive: "#0a9384",
  neutral: "#aab4b1",
  negative: "#d4583b",
  grid: "#e7eae9",
  axis: "#5a6663",
  ink: "#18211f",
  surface: "#ffffff",
} as const;
