import { specialistPayout } from "@/lib/free-visit";
import { effectivePercent, loadPercentOverrides } from "@/lib/payout-percent";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAuth, requireRole, scopedLocationWhere } from "@/lib/api-helpers";
import { resolveSettlementRange } from "@/lib/settlement-range";
import { settlementConsumptionCost } from "@/lib/material-cost";
import { visitOperatingCost } from "@/lib/operating-cost";
import { loadPercentTimelines } from "@/lib/percent-history";
import { applyMonthOverrides, type OverrideItem } from "@/lib/specialist-overrides";
import { loadMonthOverrides } from "@/lib/specialist-overrides-db";

export async function GET(req: Request) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = await requireRole(user!.role, ["ADMIN", "MANAGER", "RECEPTION"]);
  if (deny) return deny;

  const period = resolveSettlementRange(new URL(req.url));
  if (!period) {
    return NextResponse.json({ ok: false, message: "Niepoprawny zakres dat" }, { status: 400 });
  }

  const specialists = await prisma.user.findMany({
    where: { role: "SPECIALIST", isArchived: false, ...scopedLocationWhere(user!) },
    orderBy: [{ specialistCode: "asc" }, { name: "asc" }],
    select: {
      id: true,
      specialistCode: true,
      name: true,
      avatarUrl: true,
      jobTitle: true,
      payoutPercent: true,
    },
  });
  const specialistIds = specialists.map((specialist) => specialist.id);

  // Te same kryteria co w szczegółach pracownika:
  // tylko wizyty zakończone ORAZ zaakceptowane przez recepcję/admina
  const appointments = await prisma.appointment.findMany({
    where: {
      specialistId: { in: specialistIds },
      status: "COMPLETED",
      approvalStatus: "APPROVED",
      deletedAt: null,
      startsAt: { gte: period.start, lt: period.end },
      ...scopedLocationWhere(user!),
    },
    select: {
      id: true,
      specialistId: true,
      serviceId: true,
      startsAt: true,
      operatingCostAtUse: true,
      service: { select: { operatingCost: true } },
      priceEstimate: true,
      priceFinal: true,
      freeReason: true,
      consumptions: {
        select: {
          quantity: true,
          purchasePriceAtUse: true,
          salePriceAtUse: true,
          product: { select: { purchasePrice: true, salePrice: true } },
        },
      },
    },
    take: 10000,
  });

  const overridesBySpecialist = await loadPercentOverrides(specialistIds);
  // Procent obowiązujący w dniu wizyty (historia zmian), a nie bieżący.
  const timelines = await loadPercentTimelines(specialists, overridesBySpecialist);
  // Rozliczenia niestandardowe (miesiące objęte zakresem w całości) zastępują wartości policzone z wizyt.
  const monthOverrides = await loadMonthOverrides(specialistIds, period.start, period.end);

  const rows = specialists.map((specialist) => {
    const timeline = timelines.get(specialist.id)!;
    const completed = appointments.filter(
      (appointment) => appointment.specialistId === specialist.id,
    );
    const percent = specialist.payoutPercent ?? 0;

    const items: OverrideItem[] = [];

    for (const appointment of completed) {
      const appointmentMaterials = appointment.consumptions.reduce((sum, consumption) => {
        return sum + settlementConsumptionCost(consumption);
      }, 0) + visitOperatingCost(appointment);
      const appointmentRevenue = appointment.priceFinal ?? appointment.priceEstimate ?? 0;

      // Wypłata = (przychód − materiały) × % pracownika, zaokrąglana per wizyta —
      // identycznie jak w szczegółach pracownika, żeby sumy się zgadzały co do grosza.
      // Wyjątek procentowy od zabiegu nadpisuje ogólny procent pracownika.
      items.push({
        startsAt: appointment.startsAt,
        revenue: appointmentRevenue,
        materialCost: appointmentMaterials,
        payout: specialistPayout(
          appointment,
          appointmentRevenue - appointmentMaterials,
          timeline.at(appointment.serviceId, appointment.startsAt),
        ),
      });
    }
    const totals = applyMonthOverrides(items, monthOverrides.get(specialist.id) ?? []);

    return {
      specialistId: specialist.id,
      specialistCode: specialist.specialistCode,
      name: specialist.name,
      avatarUrl: specialist.avatarUrl,
      jobTitle: specialist.jobTitle,
      payoutPercent: percent,
      revenue: totals.revenue,
      materialCost: totals.materialCost,
      appointmentsCount: totals.count,
      payout: totals.payout,
      overriddenMonths: totals.overriddenMonths,
    };
  });

  return NextResponse.json({
    ok: true,
    range: period.range,
    start: period.start,
    end: period.end,
    // Recepcja widzi wynagrodzenia, bez przychodu i kosztów kliniki.
    rows: user!.role === "RECEPTION" ? rows.map(({ revenue: _revenue, materialCost: _materialCost, ...row }) => row) : rows,
  });
}
