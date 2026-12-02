// „Obowiązuje od” przy zmianie procentu specjalisty: od teraz, od 1. dnia miesiąca, od wybranej daty albo dla całej historii.
import { parseDateInput, warsawDateKey, warsawWallTimeToUtc } from "@/lib/warsaw-time";

/** Wartość z formularza: "now" | "month" | "all" | "RRRR-MM-DD". */
export type EffectiveFromInput = string;

/** Moment, od którego obowiązuje zmiana: null = od teraz; undefined = niepoprawna albo przyszła data. */
export function resolveEffectiveFrom(input: EffectiveFromInput | undefined, now = new Date()): Date | null | undefined {
  if (!input || input === "now") return null;
  if (input === "all") return new Date(0);
  const key = input === "month" ? `${warsawDateKey(now).slice(0, 7)}-01` : input;
  if (!parseDateInput(key) || key > warsawDateKey(now)) return undefined;
  const [year, month, day] = key.split("-").map(Number);
  return warsawWallTimeToUtc({ year, month, day, hour: 0, minute: 0 });
}

/** Opis do dziennika zdarzeń. */
export function describeEffectiveFrom(from: Date | null): string {
  if (!from) return "od teraz";
  if (from.getTime() === 0) return "dla całej historii";
  return `od ${warsawDateKey(from)}`;
}
