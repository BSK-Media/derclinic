import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAuth, requireRole, scopedLocationWhere } from "@/lib/api-helpers";
import { isAdminLike } from "@/lib/roles";
import { parseDateInput, warsawWallTimeToUtc } from "@/lib/warsaw-time";

export const dynamic = "force-dynamic";

const RESERVATION_SERVICE_NAME = "__DERCLINIC_REZERWACJA_CZASU__";
const LIMIT = 10;

/** Najczęściej wykonywane usługi (wizyty zakończone i zaakceptowane) w zakresie dni from–to włącznie. */
export async function GET(req: Request) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = await requireRole(user!.role, ["ADMIN", "MANAGER", "RECEPTION"]);
  if (deny) return deny;

  const url = new URL(req.url);
  const from = parseDateInput(url.searchParams.get("from"));
  const to = parseDateInput(url.searchParams.get("to"));
  if (!from || !to) return NextResponse.json({ ok: false, message: "Niepoprawny zakres dat" }, { status: 400 });

  const withRevenue = isAdminLike(user!.role);
  const appointments = await prisma.appointment.findMany({
    where: {
      deletedAt: null,
      status: "COMPLETED",
      approvalStatus: "APPROVED",
      service: { name: { not: RESERVATION_SERVICE_NAME } },
      startsAt: {
        gte: warsawWallTimeToUtc({ ...from, hour: 0, minute: 0 }),
        lt: warsawWallTimeToUtc({ ...to, day: to.day + 1, hour: 0, minute: 0 }),
      },
      ...scopedLocationWhere(user!),
    },
    select: { priceFinal: true, priceEstimate: true, customServiceName: true, service: { select: { name: true, price: true } } },
  });

  const byService = new Map<string, { name: string; count: number; revenue: number }>();
  for (const a of appointments) {
    const name = a.customServiceName || a.service?.name || "—";
    const row = byService.get(name) ?? { name, count: 0, revenue: 0 };
    row.count += 1;
    if (withRevenue) row.revenue += a.priceFinal ?? a.priceEstimate ?? a.service?.price ?? 0;
    byService.set(name, row);
  }

  return NextResponse.json({
    ok: true,
    total: appointments.length,
    services: Array.from(byService.values())
      .sort((a, b) => b.count - a.count || b.revenue - a.revenue || a.name.localeCompare(b.name, "pl"))
      .slice(0, LIMIT),
  });
}
