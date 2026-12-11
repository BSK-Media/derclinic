import { describe, expect, it } from "vitest";
import { freeVisitLabel, specialistPayout } from "./free-visit";

describe("zabieg nieodpłatny", () => {
  it("nie daje wynagrodzenia ani ujemnej wypłaty za materiały", () => {
    expect(specialistPayout({ freeReason: "BARTER" }, -5000, 40)).toBe(0);
  });

  it("zwykła wizyta liczy się jak dotąd", () => {
    expect(specialistPayout({ freeReason: null }, 10000, 40)).toBe(4000);
  });

  it("opisuje powód", () => {
    expect(freeVisitLabel({ freeReason: "OTHER", freeNote: "szkolenie" })).toBe("Nieodpłatny · inny powód (szkolenie)");
    expect(freeVisitLabel({ freeReason: null })).toBeNull();
  });
});
