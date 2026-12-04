import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { THEME } from "../theme";

const css = readFileSync(fileURLToPath(new URL("../../../../apps/web/src/app/globals.css", import.meta.url)), "utf8");
const darkBlock = css.slice(css.indexOf(".dark {"), css.indexOf("}", css.indexOf(".dark {")));
const token = (name: string) => new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(darkBlock)?.[1]?.toLowerCase();

describe("video theme", () => {
  it("uses the same Saffron night colours as the dashboard (dark mode)", () => {
    expect(THEME.bg).toBe(token("bg"));
    expect(THEME.brand).toBe(token("brand"));
    expect(THEME.brand2).toBe(token("brand-2"));
    expect(THEME.brandInk).toBe(token("brand-ink"));
    expect(THEME.turn).toBe(token("turn"));
    expect(THEME.surface).toBe(token("surface-strong"));
  });
});
