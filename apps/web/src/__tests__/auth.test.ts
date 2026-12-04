import { describe, expect, it } from "vitest";
import { isAllowedEmail } from "../lib/allowed";

describe("isAllowedEmail", () => {
  const allowed = "kumar@example.com";
  it("rejects any other email", () => {
    expect(isAllowedEmail("Other@x.com", allowed)).toBe(false);
  });
  it("accepts the allowed email case-insensitively", () => {
    expect(isAllowedEmail("KUMAR@EXAMPLE.COM", allowed)).toBe(true);
  });
  it("rejects everyone when ALLOWED_EMAIL is unset", () => {
    expect(isAllowedEmail("kumar@example.com", undefined)).toBe(false);
    expect(isAllowedEmail(null, allowed)).toBe(false);
  });
});
