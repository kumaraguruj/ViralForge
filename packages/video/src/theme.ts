/**
 * Saffron night, the channel's palette. These must equal the dashboard's dark-mode tokens in
 * apps/web/src/app/globals.css; a test fails if they drift apart.
 */
export const THEME = {
  bg: "#0b1020",
  surface: "#151b30",
  brand: "#f59e0b",
  brand2: "#fbbf24",
  brandInk: "#1f1300",
  turn: "#fde68a",
  ink: "#f1f2f8",
  indigoGlow: "rgba(99, 102, 241, 0.35)",
  saffronGlow: "rgba(245, 158, 11, 0.55)",
} as const;
