import { specialistPayout } from "@/lib/free-visit";
import { effectivePercent, loadPercentOverrides } from "@/lib/payout-percent";
import { settlementConsumptionCost } from "@/lib/material-cost";
import { visitOperatingCost } from "@/lib/operating-cost";
import { loadPercentTimelines } from "@/lib/percent-history";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAuth, requireRole, scopedLocationWhere } from "@/lib/api-helpers";
import { normalizeSidebarPermissions } from "@/lib/sidebar-permissions";
import { resolveSettlementRange } from "@/lib/settlement-range";
import { applyMonthOverrides } from "@/lib/specialist-overrides";
import { loadMonthOverrides } from "@/lib/specialist-overrides-db";

export async function GET(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = await requireRole(user!.role, ["ADMIN", "MANAGER", "RECEPTION"]);
  if (deny) return deny;

  // Ta sama logika zakresów co w liście rozliczeń specjalistów
  const period = resolveSettlementRange(new URL(req.url));
  if (!period) {
    return NextResponse.json({ ok: false, message: "Niepoprawny zakres dat" }, { status: 400 });
  }
  const { range, start, end } = period;

  const specialist = await prisma.user.findFirst({
    where: { id: params.id, ...scopedLocationWhere(user!) },
    select: {
      id: true,
      name: true,
      login: true,
      role: true,
      avatarUrl: true,
      jobTitle: true,
      specialization: true,
      location: true,
      assignedLocation: { select: { id: true, name: true } },
      baseRate: true,
      payoutPercent: true,
      sidebarPermissions: true,
    },
  });
  if (!specialist)
    return NextResponse.json({ ok: false, message: "Nie znaleziono pracownika" }, { status: 404 });

  const appointments = await prisma.appointment.findMany({
    where: { specialistId: params.id, deletedAt: null, startsAt: { gte: start, lt: end }, ...scopedLocationWhere(user!) },
    orderBy: { startsAt: "desc" },
    take: 1000,
    include: {
      patient: { select: { id: true, name: true } },
      service: { select: { id: true, name: true, operatingCost: true } },
      consumptions: {
        include: { product: { select: { id: true, name: true, purchasePrice: true, salePrice: true } } },
      },
    },
  });

  const percent = specialist.payoutPercent ?? 0;
  // Wyjątki procentowe od zabiegów nadpisują ogólny procent pracownika.
  const percentOverrides = (await loadPercentOverrides([params.id])).get(params.id);
  // Procent obowiązujący w dniu wizyty (historia zmian), a nie bieżący.
  const timeline = (await loadPercentTimelines([{ id: params.id, payoutPercent: percent }], new Map([[params.id, percentOverrides ?? new Map()]]))).get(params.id)!;

  const rows = appointments.map((a) => {
    const materialCost = a.consumptions.reduce((sum, c) => {
      return sum + settlementConsumptionCost(c);
    }, 0);
    const operatingCost = visitOperatingCost(a);
    const revenue = a.priceFinal ?? a.priceEstimate ?? 0;
    // Model rozliczeń: baza = przychód − materiały − koszt eksploatacji zabiegu, wypłata = baza × % pracownika
    const base = revenue - materialCost - operatingCost;
    const applied = timeline.explain(a.serviceId, a.startsAt);
    const rowPercent = applied.percent;
    const payout = specialistPayout(a, base, rowPercent);

    return {
      id: a.id,
      startsAt: a.startsAt,
      endsAt: a.endsAt,
      status: a.status,
      approvalStatus: a.approvalStatus,
      patient: a.patient,
      service: a.service ? { id: a.service.id, name: a.service.name } : a.service,
      customServiceName: a.customServiceName,
      revenue,
      materialCost,
      operatingCost,
      materials: a.consumptions.map((c) => ({
        id: c.id,
        productName: c.product.name,
        quantity: String(c.quantity),
        cost: settlementConsumptionCost(c),
      })),
      base,
      percent: rowPercent,
      percentKind: applied.kind,
      percentSince: applied.since ? applied.since.toISOString() : null,
      payout,
    };
  });

  // Statystyki i wypłata liczone wyłącznie z wizyt zakończonych ORAZ zaakceptowanych przez recepcję/admina
  const completed = rows.filter((r) => r.status === "COMPLETED" && r.approvalStatus === "APPROVED");
  // Rozliczenia niestandardowe (miesiące objęte zakresem w całości) zastępują wartości policzone z wizyt.
  const monthOverrides = (await loadMonthOverrides([params.id], start, end)).get(params.id) ?? [];
  const totals = applyMonthOverrides(
    completed.map((r) => ({ startsAt: new Date(r.startsAt), revenue: r.revenue, materialCost: r.materialCost + r.operatingCost, payout: r.payout })),
    monthOverrides,
  );
  const revenue = totals.revenue;
  const materialCost = totals.materialCost;
  const payout = totals.payout;
  const profit = revenue - materialCost - payout;

  // Recepcja rozlicza pracowników, ale nie widzi wyników kliniki: dostaje tylko wynagrodzenia (bez przychodu, kosztów i zysku).
  const hideClinic = user!.role === "RECEPTION";

  return NextResponse.json({
    ok: true,
    range,
    start,
    end,
    specialist: {
      ...specialist,
      location: specialist.assignedLocation.name,
      sidebarPermissions: normalizeSidebarPermissions(
        specialist.role,
        specialist.sidebarPermissions,
      ),
    },
    stats: {
      appointmentsTotal: rows.length,
      appointmentsCompleted: totals.count,
      overriddenMonths: totals.overriddenMonths,
      ...(hideClinic ? {} : { revenue, materialCost, profit }),
      payout,
      percent,
    },
    appointments: hideClinic
      ? rows.map(({ revenue: _revenue, materialCost: _materialCost, operatingCost: _operatingCost, base: _base, materials, ...row }) => ({
          ...row,
          materials: materials.map(({ cost: _cost, ...material }) => material),
        }))
      : rows,
  });
}
