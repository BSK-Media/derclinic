import { describe, expect, it } from "vitest";
import { LINK_CODE_TTL_MS, generateLinkCode, hashLinkCode, linkCodeMatches } from "./patient-link";

describe("kod łączenia konta z kartą gościa", () => {
  it("jest ważny 12 godzin", () => {
    expect(LINK_CODE_TTL_MS).toBe(12 * 60 * 60 * 1000);
  });

  it("ma 6 cyfr", () => {
    for (let i = 0; i < 50; i++) expect(generateLinkCode()).toMatch(/^\d{6}$/);
  });

  it("pasuje tylko do właściwego kodu i właściwego wpisu", () => {
    const hash = hashLinkCode("abc", "123456");
    expect(linkCodeMatches("abc", "123456", hash)).toBe(true);
    expect(linkCodeMatches("abc", "654321", hash)).toBe(false);
    expect(linkCodeMatches("xyz", "123456", hash)).toBe(false);
  });
});
