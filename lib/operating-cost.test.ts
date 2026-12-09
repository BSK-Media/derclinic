import { describe, expect, it } from "vitest";
import { visitOperatingCost } from "./operating-cost";

describe("koszt eksploatacji wizyty", () => {
  it("kwota zapisana na wizycie ma pierwszeństwo przed bieżącą z usługi", () => {
    expect(visitOperatingCost({ operatingCostAtUse: 5000, service: { operatingCost: 15000 } })).toBe(5000);
    expect(visitOperatingCost({ operatingCostAtUse: 0, service: { operatingCost: 15000 } })).toBe(0);
  });

  it("bez zapisanej kwoty liczy się bieżąca z usługi, a bez niej zero", () => {
    expect(visitOperatingCost({ operatingCostAtUse: null, service: { operatingCost: 15000 } })).toBe(15000);
    expect(visitOperatingCost({ service: null })).toBe(0);
    expect(visitOperatingCost({})).toBe(0);
  });
});
