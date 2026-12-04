import { describe, expect, it, vi } from "vitest";
import { verifySlugs } from "../verify-slugs";
import { fakePort } from "./helpers";

describe("verifySlugs", () => {
  it("reports a missing slug and changed required fields together", async () => {
    const port = fakePort({
      getRawTool: vi.fn(async (slug: string) => (slug === "A" ? { slug: "A", inputParameters: { required: ["x", "z"] } } : null)),
    });
    await expect(verifySlugs(port, ["A", "B"], { A: ["x"], B: ["y"] })).rejects.toThrow(/B: missing[\s\S]*A: required changed/);
  });

  it("passes when every slug matches its snapshot regardless of order", async () => {
    const port = fakePort({ getRawTool: vi.fn(async (slug: string) => ({ slug, inputParameters: { required: ["b", "a"] } })) });
    await expect(verifySlugs(port, ["A"], { A: ["a", "b"] })).resolves.toBeUndefined();
  });

  it("fails when a slug has no snapshot entry", async () => {
    const port = fakePort({ getRawTool: vi.fn(async (slug: string) => ({ slug, inputParameters: {} })) });
    await expect(verifySlugs(port, ["NEW"], {})).rejects.toThrow(/NEW: no snapshot/);
  });
});

describe("slice-1 snapshot", () => {
  it("the fake port passes verification for every slice-1 slug", async () => {
    const { createFakePort, SLICE1_SLUGS, SLUG_SNAPSHOT } = await import("../index");
    await expect(verifySlugs(createFakePort(), SLICE1_SLUGS, SLUG_SNAPSHOT)).resolves.toBeUndefined();
  });
});
