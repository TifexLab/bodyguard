import { describe, expect, it } from "vitest";
import { generateJoinCode, normalizeJoinCode } from "../functions/src/joinCode";

describe("join code", () => {
  it("has the XXXX-XXXX shape without look-alike characters", () => {
    for (let i = 0; i < 200; i++) expect(generateJoinCode()).toMatch(/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
  });
  it("is not repeated in a batch", () => {
    expect(new Set(Array.from({ length: 500 }, generateJoinCode)).size).toBe(500);
  });
  it("normalises typed input", () => {
    expect(normalizeJoinCode("k7qh x2md")).toBe("K7QH-X2MD");
    expect(normalizeJoinCode("K7QHX2MD")).toBe("K7QH-X2MD");
  });
  it("rejects malformed input", () => {
    expect(normalizeJoinCode("K7QH-X2M")).toBeNull();
    expect(normalizeJoinCode("K7QH-X2M0")).toBeNull();
    expect(normalizeJoinCode("")).toBeNull();
  });
});
