import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAuth, requireStrictRole } from "@/lib/api-helpers";
import { RESERVATION_SERVICE_NAME } from "@/lib/online-booking";
import { parseDateInput, warsawDateKey, warsawWallTimeToUtc } from "@/lib/warsaw-time";
import { blocksForDay, timeToMinutes, weekdayIndexMonday0 } from "@/lib/public-booking";
import { resolveRoomLocation, ROOM_ROLES, shapeRoom } from "@/lib/rooms-api";
import { FREEING_STATUSES, roomProblems, warsawSlot } from "@/lib/rooms-server";

// Zajętość gabinetów w wybranym dniu + przyszłe wizyty, którym trzeba poprawić gabinet.
export async function GET(req: Request) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = requireStrictRole(user!.role, ROOM_ROLES);
  if (deny) return deny;

  const url = new URL(req.url);
  const { locations, location } = await resolveRoomLocation(user!, url.searchParams.get("locationId"));
  const date = parseDateInput(url.searchParams.get("date")) ?? parseDateInput(warsawDateKey())!;
  if (!location) return NextResponse.json({ ok: true, locations, locationId: null, rooms: [], visits: [], assignments: [], problems: [] });

  const from = warsawWallTimeToUtc({ ...date, hour: 0, minute: 0 });
  const to = new Date(warsawWallTimeToUtc({ ...date, hour: 23, minute: 59 }).getTime() + 60000);

  // Daty w grafiku są zapisane jako północ dnia — szerszy zakres i porównanie po dacie w blocksForDay.
  const dayRange = { gte: new Date(from.getTime() - 4 * 60 * 60 * 1000), lte: new Date(to.getTime() + 4 * 60 * 60 * 1000) };
  const dateKey = `${date.year}-${String(date.month).padStart(2, "0")}-${String(date.day).padStart(2, "0")}`;

  const [rooms, appointments, problems, specialists] = await Promise.all([
    prisma.room.findMany({ where: { locationId: location.id }, orderBy: { name: "asc" }, include: { services: true } }),
    prisma.appointment.findMany({
      where: {
        locationId: location.id,
        deletedAt: null,
        status: { notIn: [...FREEING_STATUSES] },
        roomId: { not: null },
        startsAt: { gte: from, lt: to },
      },
      orderBy: { startsAt: "asc" },
      select: {
        id: true,
        roomId: true,
        startsAt: true,
        endsAt: true,
        patient: { select: { name: true } },
        service: { select: { name: true } },
        customServiceName: true,
        specialist: { select: { name: true } },
      },
    }),
    roomProblems(location.id),
    prisma.user.findMany({
      where: { role: "SPECIALIST", isArchived: false, locationId: location.id },
      orderBy: { name: "asc" },
      select: {
        name: true,
        workDays: true,
        customWorkDays: { where: { date: dayRange } },
        timeOffs: { where: { date: dayRange } },
      },
    }),
  ]);

  // Kto według grafiku ma w tym dniu który gabinet (informacja — nie rezerwuje go).
  const assignments = specialists.flatMap((specialist) => {
    const offs = specialist.timeOffs.filter((t) => t.date.toISOString().slice(0, 10) === dateKey);
    if (offs.some((t) => t.allDay)) return [];
    return blocksForDay({ ...date, workDays: specialist.workDays, customWorkDays: specialist.customWorkDays }).flatMap((block) =>
      block.roomId
        ? [
            {
              roomId: block.roomId,
              specialist: specialist.name,
              startMinutes: timeToMinutes(block.startTime),
              endMinutes: timeToMinutes(block.endTime),
              off: offs.flatMap((t) =>
                t.startTime && t.endTime ? [{ startMinutes: timeToMinutes(t.startTime), endMinutes: timeToMinutes(t.endTime) }] : [],
              ),
            },
          ]
        : [],
    );
  });

  const visits = appointments.map((a) => {
    const reservation = a.service.name === RESERVATION_SERVICE_NAME;
    const slot = warsawSlot(a.startsAt, a.endsAt);
    return {
      id: a.id,
      roomId: a.roomId!,
      startMinutes: slot.startMinutes,
      endMinutes: slot.endMinutes,
      patient: reservation ? null : a.patient.name,
      service: reservation ? "Rezerwacja czasu" : a.customServiceName || a.service.name,
      specialist: a.specialist.name,
    };
  });

  return NextResponse.json({
    ok: true,
    locations,
    locationId: location.id,
    weekday: weekdayIndexMonday0(date.year, date.month, date.day),
    rooms: rooms.map(shapeRoom),
    visits,
    assignments,
    problems: problems.map((p) => ({
      id: p.id,
      startsAt: p.startsAt,
      patient: p.service.name === RESERVATION_SERVICE_NAME ? "Rezerwacja czasu" : p.patient.name,
      specialist: p.specialist.name,
      problem: p.problem,
    })),
  });
}
