import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { warsawParts, warsawWallTimeToUtc } from "@/lib/warsaw-time";
import { blocksForDay, weekdayIndexMonday0, type CustomWorkDay, type WorkDay } from "@/lib/public-booking";
import {
  blockRoomAt,
  parseOpeningHours,
  pickFreeRoom,
  roomBusyAt,
  roomOpenAt,
  roomSupportsService,
  type RoomBusy,
  type RoomInfo,
} from "@/lib/rooms";

type Db = Prisma.TransactionClient | typeof prisma;

/** Statusy, przy których wizyta nie zajmuje gabinetu ani specjalisty. */
export const FREEING_STATUSES = ["CANCELED", "NO_SHOW"] as const;

const MARGIN = 4 * 60 * 60 * 1000;

export async function loadRooms(db: Db, locationId: string): Promise<RoomInfo[]> {
  const rows = await db.room.findMany({
    where: { locationId },
    orderBy: { name: "asc" },
    select: { id: true, name: true, isActive: true, openingHours: true, services: { select: { serviceId: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    isActive: r.isActive,
    openingHours: parseOpeningHours(r.openingHours),
    serviceIds: r.services.map((s) => s.serviceId),
  }));
}

/** Wizyta jako przedział minut w warszawskim dniu jej początku. */
export function warsawSlot(startsAt: Date, endsAt: Date) {
  const s = warsawParts(startsAt);
  const startMinutes = s.hour * 60 + s.minute;
  const duration = Math.round((endsAt.getTime() - startsAt.getTime()) / 60000);
  return {
    year: s.year,
    month: s.month,
    day: s.day,
    weekday: weekdayIndexMonday0(s.year, s.month, s.day),
    startMinutes,
    endMinutes: startMinutes + duration,
  };
}

/** Bloki grafiku specjalisty w dniu wizyty. */
export async function specialistBlocks(db: Db, specialistId: string, date: { year: number; month: number; day: number }) {
  const midnight = warsawWallTimeToUtc({ ...date, hour: 0, minute: 0 });
  const [workDays, customWorkDays] = await Promise.all([
    db.specialistWorkDay.findMany({ where: { specialistId } }),
    db.specialistCustomWorkDay.findMany({
      where: {
        specialistId,
        date: { gte: new Date(midnight.getTime() - MARGIN), lte: new Date(midnight.getTime() + 24 * 60 * 60 * 1000 + MARGIN) },
      },
    }),
  ]);
  return blocksForDay({ ...date, workDays, customWorkDays });
}

/** Wizyty i zatrzymane terminy zajmujące gabinety w podanym zakresie czasu. */
export async function roomOccupancy(
  db: Db,
  roomIds: string[],
  from: Date,
  to: Date,
  except: { appointmentId?: string; holdId?: string } = {},
) {
  if (!roomIds.length) return [] as { roomId: string; startsAt: Date; endsAt: Date }[];
  const [appointments, holds] = await Promise.all([
    db.appointment.findMany({
      where: {
        roomId: { in: roomIds },
        deletedAt: null,
        status: { notIn: [...FREEING_STATUSES] },
        startsAt: { lt: to },
        endsAt: { gt: from },
        ...(except.appointmentId ? { id: { not: except.appointmentId } } : {}),
      },
      select: { roomId: true, startsAt: true, endsAt: true },
    }),
    db.bookingHold.findMany({
      where: {
        roomId: { in: roomIds },
        appointmentId: null,
        expiresAt: { gt: new Date() },
        startsAt: { lt: to },
        endsAt: { gt: from },
        ...(except.holdId ? { id: { not: except.holdId } } : {}),
      },
      select: { roomId: true, startsAt: true, endsAt: true },
    }),
  ]);
  return [...appointments, ...holds].map((r) => ({ roomId: r.roomId!, startsAt: r.startsAt, endsAt: r.endsAt }));
}

/** Zajętość przycięta do minut jednego warszawskiego dnia. */
export function busyMinutesForDay(rows: { roomId: string; startsAt: Date; endsAt: Date }[], date: { year: number; month: number; day: number }): RoomBusy[] {
  const key = (p: { year: number; month: number; day: number }) => p.year * 10000 + p.month * 100 + p.day;
  const wanted = key(date);
  return rows.flatMap((row) => {
    const s = warsawParts(row.startsAt);
    const e = warsawParts(row.endsAt);
    if (key(s) > wanted || key(e) < wanted) return [];
    return [
      {
        roomId: row.roomId,
        startMinutes: key(s) === wanted ? s.hour * 60 + s.minute : 0,
        endMinutes: key(e) === wanted ? e.hour * 60 + e.minute : 24 * 60,
      },
    ];
  });
}

export type RoomQuery = {
  locationId: string;
  specialistId: string;
  serviceId: string | null;
  startsAt: Date;
  endsAt: Date;
  excludeAppointmentId?: string;
};

/**
 * Gabinety do wyboru przez personel. Podpowiedź: gabinet z grafiku (także zajęty — wtedy personel
 * widzi ostrzeżenie), a gdy go nie ma albo nie pasuje do usługi — pierwszy wolny pasujący.
 */
export async function roomOptions(db: Db, query: RoomQuery) {
  const rooms = await loadRooms(db, query.locationId);
  const slot = warsawSlot(query.startsAt, query.endsAt);
  const [blocks, rows] = await Promise.all([
    specialistBlocks(db, query.specialistId, slot),
    roomOccupancy(db, rooms.map((r) => r.id), query.startsAt, query.endsAt, { appointmentId: query.excludeAppointmentId }),
  ]);
  const busy = busyMinutesForDay(rows, slot);
  const options = rooms
    .filter((r) => r.isActive)
    .map((r) => ({
      id: r.id,
      name: r.name,
      busy: roomBusyAt(r.id, busy, slot.startMinutes, slot.endMinutes),
      suitable: roomSupportsService(r, query.serviceId, rooms),
      open: roomOpenAt(r, slot.weekday, slot.startMinutes, slot.endMinutes),
    }));
  const scheduled = options.find((o) => o.id === blockRoomAt(blocks, slot.startMinutes));
  const suggestedId = scheduled?.suitable
    ? scheduled.id
    : pickFreeRoom({ ...slot, rooms, busy, serviceId: query.serviceId });
  return { options, suggestedId };
}

/** Powody, dla których personel powinien potwierdzić termin (ostrzeżenia, nie blokada). */
export async function bookingWarnings(db: Db, query: RoomQuery & { roomId: string | null }) {
  const warnings: string[] = [];
  const clash = await db.appointment.findFirst({
    where: {
      specialistId: query.specialistId,
      deletedAt: null,
      status: { notIn: [...FREEING_STATUSES] },
      startsAt: { lt: query.endsAt },
      endsAt: { gt: query.startsAt },
      ...(query.excludeAppointmentId ? { id: { not: query.excludeAppointmentId } } : {}),
    },
    select: { id: true },
  });
  if (clash) warnings.push("Specjalista ma w tym czasie inną wizytę lub rezerwację.");

  if (query.roomId) {
    const { options } = await roomOptions(db, query);
    const room = options.find((o) => o.id === query.roomId);
    if (!room) warnings.push("Wybrany gabinet jest wyłączony.");
    else {
      if (room.busy) warnings.push(`${room.name} jest w tym czasie zajęty.`);
      if (!room.open) warnings.push(`${room.name}: termin jest poza godzinami dostępności gabinetu.`);
      if (!room.suitable) warnings.push(`${room.name}: w tym gabinecie nie wykonuje się wybranej usługi.`);
    }
  }
  return warnings;
}

/**
 * Po zmianie grafiku: przyszłe zaplanowane wizyty bez ręcznie wybranego gabinetu przechodzą do
 * gabinetu z grafiku. Gdy jest zajęty albo nie pasuje, wizyta zostaje bez gabinetu (trafia na listę
 * do poprawy). Blok bez gabinetu niczego nie zmienia.
 */
export async function syncSpecialistRooms(specialistId: string, now = new Date()) {
  const appointments = await prisma.appointment.findMany({
    where: { specialistId, deletedAt: null, status: "SCHEDULED", roomManual: false, startsAt: { gt: now } },
    orderBy: { startsAt: "asc" },
    select: { id: true, locationId: true, serviceId: true, roomId: true, startsAt: true, endsAt: true },
  });
  const roomsByLocation = new Map<string, RoomInfo[]>();
  for (const appt of appointments) {
    let rooms = roomsByLocation.get(appt.locationId);
    if (!rooms) {
      rooms = await loadRooms(prisma, appt.locationId);
      roomsByLocation.set(appt.locationId, rooms);
    }
    const slot = warsawSlot(appt.startsAt, appt.endsAt);
    const target = blockRoomAt(await specialistBlocks(prisma, specialistId, slot), slot.startMinutes);
    if (!target || target === appt.roomId) continue;
    const rows = await roomOccupancy(prisma, [target], appt.startsAt, appt.endsAt, { appointmentId: appt.id });
    const free = pickFreeRoom({
      ...slot,
      rooms,
      busy: busyMinutesForDay(rows, slot),
      serviceId: appt.serviceId,
      preferredRoomId: target,
    });
    await prisma.appointment.update({ where: { id: appt.id }, data: { roomId: free === target ? target : null } });
  }
}

/** Przyszłe wizyty wymagające ręcznej poprawy gabinetu. */
export async function roomProblems(locationId: string, now = new Date()) {
  const rooms = await loadRooms(prisma, locationId);
  if (!rooms.some((r) => r.isActive)) return [];
  const appointments = await prisma.appointment.findMany({
    where: { locationId, deletedAt: null, status: "SCHEDULED", startsAt: { gt: now } },
    orderBy: { startsAt: "asc" },
    select: {
      id: true,
      startsAt: true,
      endsAt: true,
      roomId: true,
      serviceId: true,
      patient: { select: { name: true } },
      service: { select: { name: true } },
      specialist: { select: { name: true } },
    },
  });
  return appointments.flatMap((appt) => {
    const slot = warsawSlot(appt.startsAt, appt.endsAt);
    const room = rooms.find((r) => r.id === appt.roomId);
    let problem: string | null = null;
    if (!room) problem = "brak gabinetu";
    else if (!room.isActive) problem = "gabinet wyłączony";
    else if (appointments.some((o) => o.id !== appt.id && o.roomId === room.id && o.startsAt < appt.endsAt && o.endsAt > appt.startsAt))
      problem = `${room.name}: dwie wizyty w tym samym czasie`;
    else if (!roomOpenAt(room, slot.weekday, slot.startMinutes, slot.endMinutes)) problem = `${room.name}: poza godzinami gabinetu`;
    else if (!roomSupportsService(room, appt.serviceId, rooms)) problem = `${room.name}: nie wykonuje się tu tej usługi`;
    return problem ? [{ ...appt, problem }] : [];
  });
}

/**
 * Dobór gabinetu dla rezerwacji online: gabinet z grafiku, a gdy zajęty lub nie pasuje — inny wolny.
 * null = lokalizacja nie ma gabinetów, więc rezerwacje działają bez nich.
 */
export async function onlineRoomPicker(
  db: Db,
  locationId: string,
  serviceId: string,
  from: Date,
  to: Date,
  except: { holdId?: string } = {},
) {
  const rooms = await loadRooms(db, locationId);
  if (!rooms.some((r) => r.isActive)) return null;
  const rows = await roomOccupancy(db, rooms.map((r) => r.id), from, to, except);
  return (date: { year: number; month: number; day: number }, schedule: { workDays: WorkDay[]; customWorkDays: CustomWorkDay[] }) => {
    const blocks = blocksForDay({ ...date, ...schedule });
    const busy = busyMinutesForDay(rows, date);
    const weekday = weekdayIndexMonday0(date.year, date.month, date.day);
    return (startMinutes: number, endMinutes: number) =>
      pickFreeRoom({
        rooms,
        busy,
        serviceId,
        weekday,
        startMinutes,
        endMinutes,
        preferredRoomId: blockRoomAt(blocks, startMinutes),
      });
  };
}
