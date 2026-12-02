import { describe, expect, it } from "vitest";
import { resolveEffectiveFrom } from "./percent-effective-from";

const now = new Date("2026-12-02T12:00:00Z");

describe("„obowiązuje od” przy zmianie procentu", () => {
  it("od teraz i dla całej historii", () => {
    expect(resolveEffectiveFrom(undefined, now)).toBeNull();
    expect(resolveEffectiveFrom("now", now)).toBeNull();
    expect(resolveEffectiveFrom("all", now)?.getTime()).toBe(0);
  });

  it("od 1. dnia miesiąca i od wybranej daty — północ czasu warszawskiego", () => {
    expect(resolveEffectiveFrom("month", now)?.toISOString()).toBe("2026-11-30T23:00:00.000Z");
    expect(resolveEffectiveFrom("2026-07-15", now)?.toISOString()).toBe("2026-07-14T22:00:00.000Z");
  });

  it("odrzuca daty z przyszłości i błędny format", () => {
    expect(resolveEffectiveFrom("2026-12-03", now)).toBeUndefined();
    expect(resolveEffectiveFrom("15.07.2026", now)).toBeUndefined();
    expect(resolveEffectiveFrom("2026-02-30", now)).toBeUndefined();
  });
});
