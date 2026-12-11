import { specialistPayout } from "@/lib/free-visit";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireAuth, requireStrictRole, scopedLocationWhere } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { formatPLNFromGrosze } from "@/lib/money";
import { loadPercentOverrides } from "@/lib/payout-percent";
import { settlementConsumptionCost } from "@/lib/material-cost";
import { visitOperatingCost } from "@/lib/operating-cost";
import { loadPercentTimelines } from "@/lib/percent-history";
import { isMonthKey, warsawMonthRange } from "@/lib/specialist-overrides";

export const dynamic = "force-dynamic";

// Rozliczenie niestandardowe specjalisty za miesiąc — administrator i recepcja (recepcja bez przychodu i kosztów kliniki). Zwraca wartości standardowe (policzone z wizyt)
// i zapisane nadpisanie, żeby można je było porównać i poprawić.
async function standardFigures(specialistId: string, month: string, scope: { locationId?: string }) {
  const { start, end } = warsawMonthRange(month);
  const specialist = await prisma.user.findUnique({ where: { id: specialistId }, select: { payoutPercent: true } });
  const percent = specialist?.payoutPercent ?? 0;
  const overrides = (await loadPercentOverrides([specialistId])).get(specialistId);
  const timeline = (await loadPercentTimelines([{ id: specialistId, payoutPercent: percent }], new Map([[specialistId, overrides ?? new Map()]]))).get(specialistId)!;
  const appointments = await prisma.appointment.findMany({
    where: {
      specialistId,
      status: "COMPLETED",
      approvalStatus: "APPROVED",
      deletedAt: null,
      startsAt: { gte: start, lt: end },
      ...scope,
    },
    select: {
      serviceId: true,
      startsAt: true,
      operatingCostAtUse: true,
      service: { select: { operatingCost: true } },
      priceFinal: true,
      freeReason: true,
      priceEstimate: true,
      consumptions: { select: { quantity: true, purchasePriceAtUse: true, salePriceAtUse: true, product: { select: { purchasePrice: true, salePrice: true } } } },
    },
    take: 10000,
  });
  let revenue = 0;
  let materialCost = 0;
  let payout = 0;
  for (const a of appointments) {
    const material = a.consumptions.reduce((sum, c) => sum + settlementConsumptionCost(c), 0) + visitOperatingCost(a);
    const price = a.priceFinal ?? a.priceEstimate ?? 0;
    revenue += price;
    materialCost += material;
    payout += specialistPayout(a, price - material, timeline.at(a.serviceId, a.startsAt));
  }
  return { appointments: appointments.length, revenue, materialCost, payout };
}

export async function GET(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = requireStrictRole(user!.role, ["ADMIN", "RECEPTION"]);
  if (deny) return deny;

  const month = new URL(req.url).searchParams.get("month") ?? "";
  if (!isMonthKey(month)) return NextResponse.json({ ok: false, message: "Podaj miesiąc (RRRR-MM)" }, { status: 400 });

  const specialist = await prisma.user.findFirst({ where: { id: params.id, ...scopedLocationWhere(user!) }, select: { id: true, name: true } });
  if (!specialist) return NextResponse.json({ ok: false, message: "Nie znaleziono pracownika" }, { status: 404 });

  const [standard, override] = await Promise.all([
    standardFigures(specialist.id, month, scopedLocationWhere(user!)),
    prisma.specialistMonthSettlement.findUnique({
      where: { specialistId_month: { specialistId: specialist.id, month } },
      include: { updatedBy: { select: { name: true } } },
    }),
  ]);

  const hideClinic = user!.role === "RECEPTION";

  return NextResponse.json({
    ok: true,
    month,
    standard: hideClinic ? { appointments: standard.appointments, payout: standard.payout } : standard,
    override: override
      ? {
          appointments: override.appointments,
          revenue: hideClinic ? null : override.revenue,
          materialCost: hideClinic ? null : override.materialCost,
          payout: override.payout,
          note: override.note,
          updatedAt: override.updatedAt.toISOString(),
          updatedBy: override.updatedBy?.name ?? null,
        }
      : null,
  });
}

const nullableGrosze = z.number().int().min(0).max(1_000_000_000).nullable();
const PutSchema = z.object({
  month: z.string(),
  appointments: z.number().int().min(0).max(100000).nullable(),
  revenue: nullableGrosze,
  materialCost: nullableGrosze,
  payout: nullableGrosze,
  note: z.string().trim().max(500).nullable().optional(),
});

// Zapis nadpisania. Gdy wszystkie pola są puste, nadpisanie jest usuwane (wracają wartości standardowe).
export async function PUT(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = requireStrictRole(user!.role, ["ADMIN", "RECEPTION"]);
  if (deny) return deny;

  const parsed = PutSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !isMonthKey(parsed.data.month)) {
    return NextResponse.json({ ok: false, message: "Niepoprawne dane" }, { status: 400 });
  }
  let d = parsed.data;
  const specialist = await prisma.user.findFirst({ where: { id: params.id, ...scopedLocationWhere(user!) }, select: { id: true, name: true } });
  if (!specialist) return NextResponse.json({ ok: false, message: "Nie znaleziono pracownika" }, { status: 404 });

  const before = await prisma.specialistMonthSettlement.findUnique({ where: { specialistId_month: { specialistId: specialist.id, month: d.month } } });
  if (user!.role === "RECEPTION") d = { ...d, revenue: before?.revenue ?? null, materialCost: before?.materialCost ?? null };
  const empty = d.appointments === null && d.revenue === null && d.materialCost === null && d.payout === null;

  if (empty) {
    if (before) await prisma.specialistMonthSettlement.delete({ where: { id: before.id } });
  } else {
    await prisma.specialistMonthSettlement.upsert({
      where: { specialistId_month: { specialistId: specialist.id, month: d.month } },
      create: {
        specialistId: specialist.id,
        month: d.month,
        appointments: d.appointments,
        revenue: d.revenue,
        materialCost: d.materialCost,
        payout: d.payout,
        note: d.note || null,
        updatedById: user!.id,
      },
      update: {
        appointments: d.appointments,
        revenue: d.revenue,
        materialCost: d.materialCost,
        payout: d.payout,
        note: d.note || null,
        updatedById: user!.id,
      },
    });
  }

  const fmt = (v: number | null) => (v === null ? "standardowo" : formatPLNFromGrosze(v));
  await logAudit({
    actorId: user!.id,
    action: empty ? "DELETE" : "UPDATE",
    entity: "SpecialistMonthSettlement",
    entityId: specialist.id,
    summary: empty
      ? `Usunięto rozliczenie niestandardowe ${specialist.name} za ${d.month} (wrócono do wartości standardowych)`
      : `Rozliczenie niestandardowe ${specialist.name} za ${d.month}: zabiegi ${d.appointments ?? "standardowo"}, przychód ${fmt(d.revenue)}, koszt ${fmt(d.materialCost)}, wynagrodzenie ${fmt(d.payout)}`,
    data: {
      month: d.month,
      before: before ? { appointments: before.appointments, revenue: before.revenue, materialCost: before.materialCost, payout: before.payout, note: before.note } : null,
      after: empty ? null : { appointments: d.appointments, revenue: d.revenue, materialCost: d.materialCost, payout: d.payout, note: d.note ?? null },
    },
  });

  return NextResponse.json({ ok: true, removed: empty });
}
