// Zabieg nieodpłatny / rozliczony poza systemem: cena 0 zł, bez płatności i bez wynagrodzenia specjalisty.
// Zużycie preparatów zapisuje się normalnie. Wizyta jest nieodpłatna, gdy ma ustawiony powód.
export const FREE_REASONS = ["FAMILY", "BARTER", "OTHER"] as const;

export const FREE_REASON_LABELS: Record<string, string> = {
  FAMILY: "rodzina",
  BARTER: "barter",
  OTHER: "inny powód",
};

export function freeVisitLabel(visit: { freeReason?: string | null; freeNote?: string | null }) {
  if (!visit.freeReason) return null;
  const reason = FREE_REASON_LABELS[visit.freeReason] ?? visit.freeReason;
  return `Nieodpłatny · ${reason}${visit.freeNote ? ` (${visit.freeNote})` : ""}`;
}

/** Specjalista nie dostaje wynagrodzenia (ani potrącenia za materiały) za zabieg nieodpłatny. */
export function specialistPayout(visit: { freeReason?: string | null }, base: number, percent: number) {
  return visit.freeReason ? 0 : Math.round((base * percent) / 100);
}
