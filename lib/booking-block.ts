import type { AppointmentChangeType, ChangeInitiator, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import {
  BOOKING_BLOCK_SETTINGS_ID,
  DEFAULT_BOOKING_BLOCK_SETTINGS,
  addMonths,
  evaluateThresholds,
  limitsFor,
  triggersDetail,
  type BookingBlockSettingsValue,
  type PatientCounts,
} from "@/lib/booking-block-rules";

type Db = Prisma.TransactionClient | typeof prisma;

export async function getBookingBlockSettings(db: Db = prisma): Promise<BookingBlockSettingsValue> {
  const row = await db.bookingBlockSettings.findUnique({ where: { id: BOOKING_BLOCK_SETTINGS_ID } });
  if (!row) return DEFAULT_BOOKING_BLOCK_SETTINGS;
  return {
    enabled: row.enabled,
    newCancel: row.newCancel,
    newResched: row.newResched,
    newNoShow: row.newNoShow,
    retCancel: row.retCancel,
    retResched: row.retResched,
    retNoShow: row.retNoShow,
    windowMonthsNew: row.windowMonthsNew,
    windowMonthsReturning: row.windowMonthsReturning,
    cancelCountMode: row.cancelCountMode === "LATE" ? "LATE" : "ALL",
    lateHours: row.lateHours,
  };
}

/** Liczby z okna weryfikacji, które porównujemy z progami (tylko zmiany z inicjatywy pacjenta). */
export async function countPatientIncidents(
  db: Db,
  patientId: string,
  settings: BookingBlockSettingsValue,
  months: number,
  now: Date,
): Promise<PatientCounts> {
  const since = addMonths(now, -months);
  const events = await db.appointmentChangeEvent.findMany({
    where: { patientId, initiator: "PATIENT", createdAt: { gte: since } },
    select: { type: true, minutesBefore: true },
  });
  const lateLimit = settings.lateHours * 60;
  const cancel = events.filter(
    (event) => event.type === "CANCELED" && (settings.cancelCountMode === "ALL" || event.minutesBefore < lateLimit),
  ).length;
  const resched = events.filter((event) => event.type === "RESCHEDULED").length;
  const noShow = await db.appointment.count({
    where: { patientId, status: "NO_SHOW", deletedAt: null, startsAt: { gte: since } },
  });
  return { cancel, resched, noShow };
}

export function isActiveBlockWhere(now: Date): Prisma.PatientBookingBlockWhereInput {
  return { status: "ACTIVE", OR: [{ endsAt: null }, { endsAt: { gt: now } }] };
}

/**
 * Sprawdza progi pacjenta i — jeśli któryś został przekroczony, a nie ma już propozycji ani aktywnej blokady —
 * zapisuje propozycję blokady do decyzji pracownika. Nigdy nie blokuje sama.
 */
export async function evaluateBlockProposal(patientId: string, db: Db = prisma, now = new Date()) {
  const settings = await getBookingBlockSettings(db);
  if (!settings.enabled) return null;

  const open = await db.patientBookingBlock.findFirst({
    where: { patientId, OR: [{ status: "PROPOSED" }, isActiveBlockWhere(now)] },
    select: { id: true },
  });
  if (open) return null;

  const completed = await db.appointment.count({ where: { patientId, status: "COMPLETED", deletedAt: null } });
  const isNew = completed === 0;
  const counts = await countPatientIncidents(db, patientId, settings, limitsFor(settings, isNew).months, now);
  const triggers = evaluateThresholds(settings, counts, isNew);
  if (!triggers) return null;

  const proposal = await db.patientBookingBlock.create({
    data: { patientId, status: "PROPOSED", reason: triggersDetail(triggers), triggers: triggers as unknown as Prisma.InputJsonValue },
  });
  await logAudit({
    actor: { type: "SYSTEM", name: "System" },
    action: "CREATE",
    entity: "PatientBookingBlock",
    entityId: proposal.id,
    summary: `Propozycja blokady rezerwacji online: ${proposal.reason}`,
    data: { patientId, triggers },
  });
  return proposal;
}

/** Zapisuje odwołanie albo przełożenie wizyty i przy zmianie z inicjatywy pacjenta sprawdza progi blokady. */
export async function recordAppointmentChange(
  input: {
    appointmentId: string;
    patientId: string;
    type: AppointmentChangeType;
    initiator: ChangeInitiator;
    originalStartsAt: Date;
    newStartsAt?: Date | null;
    actorId?: string | null;
    now?: Date;
  },
  db: Db = prisma,
) {
  const now = input.now ?? new Date();
  await db.appointmentChangeEvent.create({
    data: {
      patientId: input.patientId,
      appointmentId: input.appointmentId,
      type: input.type,
      initiator: input.initiator,
      originalStartsAt: input.originalStartsAt,
      newStartsAt: input.newStartsAt ?? null,
      minutesBefore: Math.round((input.originalStartsAt.getTime() - now.getTime()) / 60_000),
      actorId: input.actorId ?? null,
      createdAt: now,
    },
  });
  if (input.initiator === "PATIENT") await evaluateBlockProposal(input.patientId, db, now);
}

/** Zmiany statusu/terminu wizyty wykonane przez personel → zdarzenia (odwołanie, przełożenie, nieobecność). */
export async function trackAppointmentUpdate(input: {
  before: { id: string; patientId: string; status: string; startsAt: Date };
  after: { status: string; startsAt: Date };
  initiator?: ChangeInitiator;
  actorId: string;
}) {
  const initiator = input.initiator ?? "PATIENT";
  const { before, after } = input;
  try {
    if (after.status === "CANCELED" && before.status !== "CANCELED") {
      await recordAppointmentChange({
        appointmentId: before.id,
        patientId: before.patientId,
        type: "CANCELED",
        initiator,
        originalStartsAt: before.startsAt,
        actorId: input.actorId,
      });
    } else if (after.status === "NO_SHOW" && before.status !== "NO_SHOW") {
      await evaluateBlockProposal(before.patientId);
    } else if (
      before.status === "SCHEDULED" &&
      after.status === "SCHEDULED" &&
      before.startsAt.getTime() !== after.startsAt.getTime() &&
      before.startsAt.getTime() > Date.now()
    ) {
      await recordAppointmentChange({
        appointmentId: before.id,
        patientId: before.patientId,
        type: "RESCHEDULED",
        initiator,
        originalStartsAt: before.startsAt,
        newStartsAt: after.startsAt,
        actorId: input.actorId,
      });
    }
  } catch (error) {
    // Statystyki nie mogą zablokować zapisu wizyty.
    console.error("trackAppointmentUpdate", error);
  }
}

/** Czy rezerwacja online jest zablokowana dla pacjenta (konto lub dane z formularza w danej lokalizacji). */
export async function findActiveBookingBlock(input: {
  patientId?: string | null;
  phone?: string | null;
  email?: string | null;
  locationId: string;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  const ids = new Set<string>();
  if (input.patientId) ids.add(input.patientId);
  const contactFilters: Prisma.PatientWhereInput[] = [];
  if (input.phone) contactFilters.push({ phone: input.phone });
  if (input.email) contactFilters.push({ email: { equals: input.email, mode: "insensitive" } });
  if (contactFilters.length) {
    const rows = await prisma.patient.findMany({
      where: { locationId: input.locationId, OR: contactFilters },
      select: { id: true },
      take: 20,
    });
    rows.forEach((row) => ids.add(row.id));
  }
  if (ids.size === 0) return null;
  return prisma.patientBookingBlock.findFirst({
    where: { patientId: { in: Array.from(ids) }, ...isActiveBlockWhere(now) },
    select: { id: true, endsAt: true },
  });
}

export const FALLBACK_RECEPTION_PHONE = "570 070 750";

export async function receptionPhoneFor(locationId: string) {
  const location = await prisma.location.findUnique({ where: { id: locationId }, select: { phone: true } });
  return location?.phone?.trim() || FALLBACK_RECEPTION_PHONE;
}
