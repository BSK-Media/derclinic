import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAuth, requireStrictRole } from "@/lib/api-helpers";
import { RESERVATION_SERVICE_NAME } from "@/lib/online-booking";
import { parseDateInput, warsawDateKey, warsawWallTimeToUtc } from "@/lib/warsaw-time";
import { weekdayIndexMonday0 } from "@/lib/public-booking";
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
  if (!location) return NextResponse.json({ ok: true, locations, locationId: null, rooms: [], visits: [], problems: [] });

  const from = warsawWallTimeToUtc({ ...date, hour: 0, minute: 0 });
  const to = new Date(warsawWallTimeToUtc({ ...date, hour: 23, minute: 59 }).getTime() + 60000);

  const [rooms, appointments, problems] = await Promise.all([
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
  ]);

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
    problems: problems.map((p) => ({
      id: p.id,
      startsAt: p.startsAt,
      patient: p.service.name === RESERVATION_SERVICE_NAME ? "Rezerwacja czasu" : p.patient.name,
      specialist: p.specialist.name,
      problem: p.problem,
    })),
  });
}
