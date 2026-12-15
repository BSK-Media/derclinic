// Czysta logika progów blokady rezerwacji online (bez dostępu do bazy — łatwa do testowania).

export type BookingBlockSettingsValue = {
  enabled: boolean;
  newCancel: number;
  newResched: number;
  newNoShow: number;
  retCancel: number;
  retResched: number;
  retNoShow: number;
  windowMonthsNew: number;
  windowMonthsReturning: number;
  cancelCountMode: "ALL" | "LATE";
  lateHours: number;
};

export const DEFAULT_BOOKING_BLOCK_SETTINGS: BookingBlockSettingsValue = {
  enabled: true,
  newCancel: 2,
  newResched: 3,
  newNoShow: 1,
  retCancel: 3,
  retResched: 4,
  retNoShow: 2,
  windowMonthsNew: 12,
  windowMonthsReturning: 12,
  cancelCountMode: "ALL",
  lateHours: 24,
};

export const BOOKING_BLOCK_SETTINGS_ID = "booking-block";

export type PatientCounts = {
  // Odwołania z inicjatywy pacjenta (po uwzględnieniu trybu „tylko późne”).
  cancel: number;
  resched: number;
  noShow: number;
};

export type BlockTrigger = { count: number; limit: number };
export type BlockTriggers = {
  cancel?: BlockTrigger;
  resched?: BlockTrigger;
  noShow?: BlockTrigger;
  windowMonths: number;
  isNew: boolean;
};

export function limitsFor(settings: BookingBlockSettingsValue, isNew: boolean) {
  return isNew
    ? { cancel: settings.newCancel, resched: settings.newResched, noShow: settings.newNoShow, months: settings.windowMonthsNew }
    : { cancel: settings.retCancel, resched: settings.retResched, noShow: settings.retNoShow, months: settings.windowMonthsReturning };
}

/** Zwraca przekroczone progi albo null, gdy żaden nie został osiągnięty (próg 0 = wyłączony). */
export function evaluateThresholds(
  settings: BookingBlockSettingsValue,
  counts: PatientCounts,
  isNew: boolean,
): BlockTriggers | null {
  if (!settings.enabled) return null;
  const limits = limitsFor(settings, isNew);
  const triggers: BlockTriggers = { windowMonths: limits.months, isNew };
  let hit = false;
  if (limits.cancel > 0 && counts.cancel >= limits.cancel) {
    triggers.cancel = { count: counts.cancel, limit: limits.cancel };
    hit = true;
  }
  if (limits.resched > 0 && counts.resched >= limits.resched) {
    triggers.resched = { count: counts.resched, limit: limits.resched };
    hit = true;
  }
  if (limits.noShow > 0 && counts.noShow >= limits.noShow) {
    triggers.noShow = { count: counts.noShow, limit: limits.noShow };
    hit = true;
  }
  return hit ? triggers : null;
}

/** „1 wizyta”, „2 wizyty”, „5 wizyt”. */
export function pluralVisits(count: number) {
  if (count === 1) return "wizyta";
  const lastTwo = count % 100;
  const last = count % 10;
  if (last >= 2 && last <= 4 && !(lastTwo >= 12 && lastTwo <= 14)) return "wizyty";
  return "wizyt";
}

/** Tytuł alertu, np. „Osiągnięto limit odwołanych wizyt i nieobecności”. */
export function triggersTitle(triggers: BlockTriggers) {
  const parts: string[] = [];
  if (triggers.cancel) parts.push("odwołanych wizyt");
  if (triggers.resched) parts.push("przełożonych wizyt");
  if (triggers.noShow) parts.push("nieobecności");
  return `Osiągnięto limit ${parts.join(", ").replace(/, ([^,]*)$/, " i $1")}`;
}

/** Opis liczb, np. „Odwołane: 3 (limit 3) · Nieobecności: 1 (limit 1) — ostatnie 12 mies.”. */
export function triggersDetail(triggers: BlockTriggers) {
  const parts: string[] = [];
  if (triggers.cancel) parts.push(`odwołane wizyty: ${triggers.cancel.count} (limit ${triggers.cancel.limit})`);
  if (triggers.resched) parts.push(`przełożone wizyty: ${triggers.resched.count} (limit ${triggers.resched.limit})`);
  if (triggers.noShow) parts.push(`nieobecności bez odwołania: ${triggers.noShow.count} (limit ${triggers.noShow.limit})`);
  const text = parts.join(" · ");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)} — w ciągu ostatnich ${triggers.windowMonths} mies.${triggers.isNew ? " Nowy pacjent." : ""}`;
}

export const BLOCK_DURATIONS = ["30D", "3M", "6M", "FOREVER", "DATE"] as const;
export type BlockDuration = (typeof BLOCK_DURATIONS)[number];

export const BLOCK_DURATION_LABELS: Record<BlockDuration, string> = {
  "30D": "30 dni",
  "3M": "3 miesiące",
  "6M": "6 miesięcy",
  FOREVER: "Do odwołania",
  DATE: "Do wskazanej daty",
};

export function addMonths(date: Date, months: number) {
  const result = new Date(date.getTime());
  result.setUTCMonth(result.getUTCMonth() + months);
  return result;
}

/** Koniec blokady dla wybranego czasu trwania; null = do odwołania. `endDate` tylko dla DATE (już jako znacznik czasu). */
export function blockEndsAt(duration: BlockDuration, now: Date, endDate: Date | null): Date | null {
  if (duration === "30D") return new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  if (duration === "3M") return addMonths(now, 3);
  if (duration === "6M") return addMonths(now, 6);
  if (duration === "DATE") return endDate;
  return null;
}

export const NEUTRAL_BLOCK_TITLE = "Rezerwacja telefoniczna";
export const NEUTRAL_BLOCK_MESSAGE =
  "W celu umówienia kolejnej wizyty prosimy o bezpośredni kontakt z recepcją DerClinic. Pomożemy Ci znaleźć dogodny termin.";
