import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAuth, requireStrictRole, scopedLocationWhere } from "@/lib/api-helpers";
import { resolveStaffNames } from "@/lib/audit";

// Statystyki karty pacjenta: wizyty odbyte, odwołane i przełożone (z podziałem na inicjatora) oraz nieobecności.
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = requireStrictRole(user!.role, ["ADMIN", "MANAGER", "RECEPTION"]);
  if (deny) return deny;

  const patient = await prisma.patient.findFirst({
    where: { id: params.id, ...scopedLocationWhere(user!) },
    select: { id: true },
  });
  if (!patient) return NextResponse.json({ ok: false, message: "Nie znaleziono pacjenta" }, { status: 404 });

  const visitSelect = {
    id: true,
    startsAt: true,
    customServiceName: true,
    service: { select: { name: true } },
  } as const;
  const [completedCount, noShowCount, completed, noShow, events] = await Promise.all([
    prisma.appointment.count({ where: { patientId: params.id, status: "COMPLETED", deletedAt: null } }),
    prisma.appointment.count({ where: { patientId: params.id, status: "NO_SHOW", deletedAt: null } }),
    prisma.appointment.findMany({
      where: { patientId: params.id, status: "COMPLETED", deletedAt: null },
      orderBy: { startsAt: "desc" },
      take: 100,
      select: visitSelect,
    }),
    prisma.appointment.findMany({
      where: { patientId: params.id, status: "NO_SHOW", deletedAt: null },
      orderBy: { startsAt: "desc" },
      take: 100,
      select: visitSelect,
    }),
    prisma.appointmentChangeEvent.findMany({
      where: { patientId: params.id },
      orderBy: { createdAt: "desc" },
      take: 300,
      include: { appointment: { select: { customServiceName: true, service: { select: { name: true } } } } },
    }),
  ]);
  const staff = await resolveStaffNames(events.map((event) => event.actorId));

  const visit = (a: (typeof completed)[number]) => ({
    id: a.id,
    startsAt: a.startsAt,
    serviceName: a.customServiceName || a.service.name,
  });
  const change = (e: (typeof events)[number]) => ({
    id: e.id,
    type: e.type,
    initiator: e.initiator,
    createdAt: e.createdAt,
    originalStartsAt: e.originalStartsAt,
    newStartsAt: e.newStartsAt,
    minutesBefore: e.minutesBefore,
    appointmentId: e.appointmentId,
    serviceName: e.appointment.customServiceName || e.appointment.service.name,
    actorName: e.actorId ? (staff.get(e.actorId) ?? null) : null,
  });
  const count = (type: string, initiator: string) =>
    events.filter((event) => event.type === type && event.initiator === initiator).length;

  return NextResponse.json({
    ok: true,
    counts: {
      completed: completedCount,
      canceledByPatient: count("CANCELED", "PATIENT"),
      rescheduledByPatient: count("RESCHEDULED", "PATIENT"),
      noShow: noShowCount,
      canceledByClinic: count("CANCELED", "CLINIC"),
      rescheduledByClinic: count("RESCHEDULED", "CLINIC"),
    },
    completed: completed.map(visit),
    noShow: noShow.map(visit),
    changes: events.map(change),
  });
}
