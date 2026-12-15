import { describe, expect, it } from "vitest";
import {
  DEFAULT_BOOKING_BLOCK_SETTINGS as S,
  blockEndsAt,
  evaluateThresholds,
  pluralVisits,
  triggersDetail,
  triggersTitle,
} from "./booking-block-rules";

describe("progi blokady rezerwacji online", () => {
  it("nowy pacjent: 2 odwołania wystarczą, 1 nie", () => {
    expect(evaluateThresholds(S, { cancel: 1, resched: 0, noShow: 0 }, true)).toBeNull();
    const hit = evaluateThresholds(S, { cancel: 2, resched: 0, noShow: 0 }, true);
    expect(hit?.cancel).toEqual({ count: 2, limit: 2 });
  });

  it("pacjent powracający ma wyższe progi", () => {
    expect(evaluateThresholds(S, { cancel: 2, resched: 3, noShow: 1 }, false)).toBeNull();
    expect(evaluateThresholds(S, { cancel: 0, resched: 0, noShow: 2 }, false)?.noShow?.limit).toBe(2);
  });

  it("jedna nieobecność blokuje propozycję dla nowego pacjenta", () => {
    expect(evaluateThresholds(S, { cancel: 0, resched: 0, noShow: 1 }, true)?.noShow).toBeDefined();
  });

  it("próg 0 wyłącza dany warunek, a wyłączona funkcja nic nie proponuje", () => {
    expect(evaluateThresholds({ ...S, newNoShow: 0 }, { cancel: 0, resched: 0, noShow: 9 }, true)).toBeNull();
    expect(evaluateThresholds({ ...S, enabled: false }, { cancel: 9, resched: 9, noShow: 9 }, true)).toBeNull();
  });

  it("odmiana i opisy", () => {
    expect([1, 2, 5, 12, 22].map(pluralVisits)).toEqual(["wizyta", "wizyty", "wizyt", "wizyt", "wizyty"]);
    const hit = evaluateThresholds(S, { cancel: 3, resched: 0, noShow: 1 }, false)!;
    expect(triggersTitle(hit)).toBe("Osiągnięto limit odwołanych wizyt");
    const both = evaluateThresholds(S, { cancel: 3, resched: 0, noShow: 2 }, false)!;
    expect(triggersTitle(both)).toBe("Osiągnięto limit odwołanych wizyt i nieobecności");
    expect(triggersDetail(hit)).toContain("Odwołane wizyty: 3 (limit 3)");
  });

  it("czas trwania blokady", () => {
    const now = new Date("2026-12-16T10:00:00Z");
    expect(blockEndsAt("30D", now, null)?.toISOString()).toBe("2027-01-15T10:00:00.000Z");
    expect(blockEndsAt("3M", now, null)?.toISOString()).toBe("2027-03-16T10:00:00.000Z");
    expect(blockEndsAt("FOREVER", now, null)).toBeNull();
    const date = new Date("2027-02-01T22:59:00Z");
    expect(blockEndsAt("DATE", now, date)).toBe(date);
  });
});
