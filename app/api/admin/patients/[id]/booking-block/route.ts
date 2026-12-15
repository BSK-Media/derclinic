import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireAuth, requireStrictRole, scopedLocationWhere } from "@/lib/api-helpers";
import { logAudit, resolveStaffNames } from "@/lib/audit";
import { isActiveBlockWhere } from "@/lib/booking-block";
import { BLOCK_DURATIONS, blockEndsAt, type BlockDuration } from "@/lib/booking-block-rules";
import { warsawWallTimeToUtc } from "@/lib/warsaw-time";

const ROLES = ["ADMIN", "MANAGER", "RECEPTION"];

async function loadPatient(id: string, user: { locationScopeId: string | null }) {
  return prisma.patient.findFirst({ where: { id, ...scopedLocationWhere(user) }, select: { id: true, name: true } });
}

// Aktywna blokada, oczekująca propozycja i historia wcześniejszych ograniczeń pacjenta.
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = requireStrictRole(user!.role, ROLES);
  if (deny) return deny;
  if (!(await loadPatient(params.id, user!))) {
    return NextResponse.json({ ok: false, message: "Nie znaleziono pacjenta" }, { status: 404 });
  }

  const rows = await prisma.patientBookingBlock.findMany({
    where: { patientId: params.id },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  const staff = await resolveStaffNames(rows.flatMap((row) => [row.decidedById, row.liftedById]));
  const now = new Date();
  const view = (row: (typeof rows)[number]) => ({
    id: row.id,
    status: row.status,
    reason: row.reason,
    triggers: row.triggers,
    createdAt: row.createdAt,
    decidedAt: row.decidedAt,
    decidedByName: row.decidedById ? (staff.get(row.decidedById) ?? null) : null,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    note: row.note,
    liftedAt: row.liftedAt,
    liftedByName: row.liftedById ? (staff.get(row.liftedById) ?? null) : null,
    // Blokada wygasła z upływem czasu.
    expired: row.status === "ACTIVE" && row.endsAt !== null && row.endsAt <= now,
  });
  const views = rows.map(view);
  return NextResponse.json({
    ok: true,
    active: views.find((row) => row.status === "ACTIVE" && !row.expired) ?? null,
    proposal: views.find((row) => row.status === "PROPOSED") ?? null,
    history: views.filter((row) => row.status === "DISMISSED" || row.status === "LIFTED" || row.expired),
  });
}

const CreateSchema = z.object({
  duration: z.enum(BLOCK_DURATIONS),
  // Dla „Do wskazanej daty”: ostatni dzień blokady (RRRR-MM-DD).
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  note: z.string().trim().max(300).optional().default(""),
  // Gdy decyzja dotyczy istniejącej propozycji.
  proposalId: z.string().min(1).optional(),
});

// Wprowadzenie blokady: decyzja pracownika po propozycji systemu albo ręczna blokada z karty pacjenta.
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = requireStrictRole(user!.role, ROLES);
  if (deny) return deny;
  const patient = await loadPatient(params.id, user!);
  if (!patient) return NextResponse.json({ ok: false, message: "Nie znaleziono pacjenta" }, { status: 404 });

  const parsed = CreateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, message: "Niepoprawne dane" }, { status: 400 });
  const body = parsed.data;

  const now = new Date();
  let endDate: Date | null = null;
  if (body.duration === "DATE") {
    if (!body.endDate) return NextResponse.json({ ok: false, message: "Wskaż datę końca blokady." }, { status: 400 });
    const [year, month, day] = body.endDate.split("-").map(Number);
    endDate = warsawWallTimeToUtc({ year, month, day, hour: 23, minute: 59 });
    if (endDate <= now) return NextResponse.json({ ok: false, message: "Data końca blokady musi być w przyszłości." }, { status: 400 });
  }
  const endsAt = blockEndsAt(body.duration as BlockDuration, now, endDate);

  const existingActive = await prisma.patientBookingBlock.findFirst({
    where: { patientId: params.id, ...isActiveBlockWhere(now) },
    select: { id: true },
  });
  if (existingActive) {
    return NextResponse.json({ ok: false, message: "Pacjent ma już aktywną blokadę rezerwacji online." }, { status: 409 });
  }

  const proposal = body.proposalId
    ? await prisma.patientBookingBlock.findFirst({
        where: { id: body.proposalId, patientId: params.id, status: "PROPOSED" },
        select: { id: true, reason: true },
      })
    : null;
  if (body.proposalId && !proposal) {
    return NextResponse.json({ ok: false, message: "Ta propozycja została już rozpatrzona." }, { status: 409 });
  }

  const data = { status: "ACTIVE" as const, decidedAt: now, decidedById: user!.id, startsAt: now, endsAt, note: body.note || null };
  const block = proposal
    ? await prisma.patientBookingBlock.update({ where: { id: proposal.id }, data })
    : await prisma.patientBookingBlock.create({
        data: { patientId: params.id, reason: "Blokada wprowadzona ręcznie przez pracownika.", ...data },
      });

  await logAudit({
    actorId: user!.id,
    action: "CREATE",
    entity: "PatientBookingBlock",
    entityId: block.id,
    summary: `Blokada rezerwacji online: ${patient.name} — ${endsAt ? `do ${endsAt.toLocaleDateString("pl-PL", { timeZone: "Europe/Warsaw" })}` : "do odwołania"}`,
    data: { patientId: params.id, duration: body.duration, endsAt, reason: block.reason, note: body.note || undefined },
  });
  return NextResponse.json({ ok: true, id: block.id });
}

const PatchSchema = z.object({ action: z.enum(["dismiss", "lift"]), id: z.string().min(1) });

// „Odrzuć propozycję” albo zdjęcie aktywnej blokady przed czasem.
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = requireStrictRole(user!.role, ROLES);
  if (deny) return deny;
  const patient = await loadPatient(params.id, user!);
  if (!patient) return NextResponse.json({ ok: false, message: "Nie znaleziono pacjenta" }, { status: 404 });

  const parsed = PatchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, message: "Niepoprawne dane" }, { status: 400 });
  const now = new Date();

  const result =
    parsed.data.action === "dismiss"
      ? await prisma.patientBookingBlock.updateMany({
          where: { id: parsed.data.id, patientId: params.id, status: "PROPOSED" },
          data: { status: "DISMISSED", decidedAt: now, decidedById: user!.id },
        })
      : await prisma.patientBookingBlock.updateMany({
          where: { id: parsed.data.id, patientId: params.id, ...isActiveBlockWhere(now) },
          data: { status: "LIFTED", liftedAt: now, liftedById: user!.id },
        });
  if (result.count === 0) {
    return NextResponse.json({ ok: false, message: "Ta pozycja została już rozpatrzona." }, { status: 409 });
  }
  await logAudit({
    actorId: user!.id,
    action: "UPDATE",
    entity: "PatientBookingBlock",
    entityId: parsed.data.id,
    summary:
      parsed.data.action === "dismiss"
        ? `Odrzucono propozycję blokady rezerwacji online: ${patient.name}`
        : `Zdjęto blokadę rezerwacji online: ${patient.name}`,
    data: { patientId: params.id, action: parsed.data.action },
  });
  return NextResponse.json({ ok: true });
}
