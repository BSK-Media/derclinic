import { warsawParts, warsawWallTimeToUtc } from "@/lib/warsaw-time";

// W jednym dniu specjalista może mieć kilka bloków godzin, każdy z własnym domyślnym gabinetem.
export type WorkDay = { weekday: number; startTime: string; endTime: string; roomId?: string | null };
export type CustomWorkDay = { date: Date | string; startTime: string; endTime: string; roomId?: string | null };
export type TimeOff = {
  date: Date | string;
  allDay: boolean;
  startTime: string | null;
  endTime: string | null;
};
export type BusyRange = { startMinutes: number; endMinutes: number };

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function dateKeyOf(value: Date | string) {
  const date = value instanceof Date ? value : new Date(value);
  // customWorkDays/timeOffs są zapisywane jako północ dnia, którego dotyczą —
  // odczytujemy datę bezpośrednio z UTC, tak samo jak reszta panelu admina.
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

export function timeToMinutes(value: string) {
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
}

export function minutesToTime(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${pad(h)}:${pad(m)}`;
}

// Poniedziałek = 0 ... niedziela = 6, zgodnie z konwencją używaną w kalendarzu admina.
export function weekdayIndexMonday0(year: number, month: number, day: number) {
  const d = new Date(Date.UTC(year, month - 1, day));
  return (d.getUTCDay() + 6) % 7;
}

/** Bloki pracy w danym dniu: niestandardowe zastępują w całości wzorzec tygodniowy. */
export function blocksForDay({
  year,
  month,
  day,
  workDays,
  customWorkDays,
}: {
  year: number;
  month: number;
  day: number;
  workDays: WorkDay[];
  customWorkDays: CustomWorkDay[];
}): { startTime: string; endTime: string; roomId?: string | null }[] {
  const dateKey = `${year}-${pad(month)}-${pad(day)}`;
  const custom = customWorkDays.filter((item) => dateKeyOf(item.date) === dateKey);
  const weekday = weekdayIndexMonday0(year, month, day);
  const blocks = custom.length ? custom : workDays.filter((item) => item.weekday === weekday);
  return [...blocks].sort((a, b) => a.startTime.localeCompare(b.startTime));
}

function workWindowsForDay({
  year,
  month,
  day,
  workDays,
  customWorkDays,
  timeOffs,
}: {
  year: number;
  month: number;
  day: number;
  workDays: WorkDay[];
  customWorkDays: CustomWorkDay[];
  timeOffs: TimeOff[];
}) {
  const dateKey = `${year}-${pad(month)}-${pad(day)}`;
  const blocks = blocksForDay({ year, month, day, workDays, customWorkDays });

  const dayOffs = timeOffs.filter((item) => dateKeyOf(item.date) === dateKey);
  if (!blocks.length || dayOffs.some((item) => item.allDay)) return null;

  // Stykające się bloki (zmiana gabinetu bez przerwy) to dla dostępności specjalisty jeden ciągły przedział.
  const windows: BusyRange[] = [];
  for (const block of blocks) {
    const start = timeToMinutes(block.startTime);
    const end = timeToMinutes(block.endTime);
    const last = windows[windows.length - 1];
    if (last && start <= last.endMinutes) last.endMinutes = Math.max(last.endMinutes, end);
    else windows.push({ startMinutes: start, endMinutes: end });
  }

  const blockedRanges = dayOffs
    .filter((item) => !item.allDay && item.startTime && item.endTime)
    .map((item) => ({
      start: timeToMinutes(item.startTime!),
      end: timeToMinutes(item.endTime!),
    }));

  return { windows, blockedRanges };
}

/** Czy specjalista pracuje w danym dniu (grafik tygodniowy lub niestandardowy dzień pracy, bez całodniowego wolnego). */
export function isWorkingOnDay(input: {
  year: number;
  month: number;
  day: number;
  workDays: WorkDay[];
  customWorkDays: CustomWorkDay[];
  timeOffs: TimeOff[];
}) {
  return workWindowsForDay(input) !== null;
}

// Zwraca dostępne godziny startu (HH:MM czasu warszawskiego) dla danego dnia.
export function computeFreeSlots({
  year,
  month,
  day,
  durationMin,
  stepMin = 15,
  workDays,
  customWorkDays,
  timeOffs,
  busyRanges,
  now,
  minLeadMinutes = 60,
  isSlotAllowed,
}: {
  year: number;
  month: number;
  day: number;
  durationMin: number;
  stepMin?: number;
  workDays: WorkDay[];
  customWorkDays: CustomWorkDay[];
  timeOffs: TimeOff[];
  busyRanges: BusyRange[];
  now?: Date;
  // Ile minut wyprzedzenia wymagamy przy rezerwacji na dziś (żeby nie proponować terminu za 2 minuty).
  minLeadMinutes?: number;
  // Dodatkowy warunek na termin, np. czy jest wolny pasujący gabinet.
  isSlotAllowed?: (startMinutes: number, endMinutes: number) => boolean;
}): string[] {
  const dayWindows = workWindowsForDay({ year, month, day, workDays, customWorkDays, timeOffs });
  if (!dayWindows) return [];

  let minStartMinutes = 0;
  if (now) {
    const nowParts = warsawParts(now);
    const isToday = nowParts.year === year && nowParts.month === month && nowParts.day === day;
    if (isToday) {
      minStartMinutes = nowParts.hour * 60 + nowParts.minute + minLeadMinutes;
    } else {
      const nowAsDayNumber = nowParts.year * 10000 + nowParts.month * 100 + nowParts.day;
      const dayAsNumber = year * 10000 + month * 100 + day;
      if (dayAsNumber < nowAsDayNumber) return [];
    }
  }

  const slots: string[] = [];
  for (const window of dayWindows.windows) {
    for (let start = window.startMinutes; start + durationMin <= window.endMinutes; start += stepMin) {
      if (start < minStartMinutes) continue;
      const end = start + durationMin;
      const overlapsBlocked = dayWindows.blockedRanges.some((r) => start < r.end && end > r.start);
      if (overlapsBlocked) continue;
      const overlapsBusy = busyRanges.some((r) => start < r.endMinutes && end > r.startMinutes);
      if (overlapsBusy) continue;
      if (isSlotAllowed && !isSlotAllowed(start, end)) continue;
      slots.push(minutesToTime(start));
    }
  }
  return slots;
}

// Konwertuje wizyty (UTC) danego specjalisty na zajęte przedziały minut w warszawskim dniu.
export function busyRangesForWarsawDay(
  appointments: { startsAt: Date; endsAt: Date }[],
  year: number,
  month: number,
  day: number,
): BusyRange[] {
  const dateKey = `${year}-${pad(month)}-${pad(day)}`;
  const ranges: BusyRange[] = [];
  for (const appt of appointments) {
    const startParts = warsawParts(appt.startsAt);
    const startKey = `${startParts.year}-${pad(startParts.month)}-${pad(startParts.day)}`;
    const endParts = warsawParts(appt.endsAt);
    const endKey = `${endParts.year}-${pad(endParts.month)}-${pad(endParts.day)}`;

    const startMinutes = startKey === dateKey ? startParts.hour * 60 + startParts.minute : 0;
    const endMinutes = endKey === dateKey ? endParts.hour * 60 + endParts.minute : 24 * 60;
    if (startKey > dateKey || endKey < dateKey) continue;
    ranges.push({ startMinutes, endMinutes });
  }
  return ranges;
}

export function slotToUtc(year: number, month: number, day: number, time: string) {
  const [hour, minute] = time.split(":").map(Number);
  return warsawWallTimeToUtc({ year, month, day, hour, minute });
}
