// Stały koszt eksploatacji zabiegu (np. zużycie aparatu) — doliczany do kosztów wizyty obok materiałów.
// Kwota zapisana na wizycie (operatingCostAtUse) chroni historię przed późniejszą zmianą w usłudze;
// gdy jej brak, obowiązuje bieżąca kwota z usługi.

export type OperatingCostSource = {
  operatingCostAtUse?: number | null;
  service?: { operatingCost?: number | null } | null;
};

/** Koszt eksploatacji wizyty w groszach. */
export function visitOperatingCost(appointment: OperatingCostSource): number {
  return appointment.operatingCostAtUse ?? appointment.service?.operatingCost ?? 0;
}
