import { prisma } from "@/lib/db";
import { parseDateInput, warsawDateKey, warsawWallTimeToUtc } from "@/lib/warsaw-time";

const RESERVATION_SERVICE_NAME = "__DERCLINIC_REZERWACJA_CZASU__";
export const EXPIRY_ALERT_DAYS = 60;

const UNIT_LABELS: Record<string, string> = {
  UNIT: "szt.",
  ML: "ml",
  MG: "mg",
  G: "g",
  AMPULE: "amp.",
  BOTOX_UNIT: "j. botoksu",
};

const unitLabel = (product: { unit: string; customUnit: string | null }) =>
  product.customUnit || UNIT_LABELS[product.unit] || product.unit;

/** Dane górnej części panelu operacyjnego — „dziś” liczone według czasu warszawskiego. */
export async function loadPanel(locationScopeId: string | null, withRevenue: boolean) {
  const now = new Date();
  const date = warsawDateKey(now);
  const day = parseDateInput(date)!;
  const from = warsawWallTimeToUtc({ ...day, hour: 0, minute: 0 });
  const to = warsawWallTimeToUtc({ ...day, day: day.day + 1, hour: 0, minute: 0 });

  const location = locationScopeId ? { locationId: locationScopeId } : {};
  const warehouse = locationScopeId ? { warehouse: { locationId: locationScopeId } } : {};
  const visit = { deletedAt: null, service: { name: { not: RESERVATION_SERVICE_NAME } } };
  const today = { ...visit, ...location, startsAt: { gte: from, lt: to } };

  const [completed, remaining, firstVisits, billable, minimums, lots] = await Promise.all([
    prisma.appointment.count({ where: { ...today, status: "COMPLETED" } }),
    prisma.appointment.count({ where: { ...today, status: "SCHEDULED", endsAt: { gt: now } } }),
    // Pacjent, który ma dziś wizytę i nie miał żadnej wcześniejszej.
    prisma.patient.count({
      where: {
        AND: [
          { appointments: { some: { ...today, status: { in: ["SCHEDULED", "COMPLETED"] } } } },
          { appointments: { none: { ...visit, startsAt: { lt: from }, status: { in: ["SCHEDULED", "COMPLETED"] } } } },
        ],
      },
    }),
    withRevenue
      ? prisma.appointment.findMany({
          where: { ...today, status: "COMPLETED", approvalStatus: "APPROVED" },
          select: { priceFinal: true, priceEstimate: true, service: { select: { price: true } } },
        })
      : Promise.resolve([]),
    prisma.stockMinimum.findMany({
      where: { ...warehouse, product: { isActive: true } },
      select: {
        productId: true,
        warehouseId: true,
        quantity: true,
        product: { select: { name: true, unit: true, customUnit: true, stocks: { select: { warehouseId: true, quantity: true } } } },
        warehouse: { select: { name: true } },
      },
    }),
    prisma.productLot.findMany({
      where: {
        ...warehouse,
        quantity: { gt: 0 },
        expiryDate: { not: null, lte: new Date(now.getTime() + EXPIRY_ALERT_DAYS * 24 * 3600 * 1000) },
      },
      orderBy: { expiryDate: "asc" },
      select: {
        id: true,
        productId: true,
        batchNumber: true,
        expiryDate: true,
        quantity: true,
        product: { select: { name: true, unit: true, customUnit: true } },
        warehouse: { select: { name: true } },
      },
    }),
  ]);

  const shortages = minimums
    .map((m) => ({
      productId: m.productId,
      name: m.product.name,
      unit: unitLabel(m.product),
      warehouse: m.warehouse.name,
      quantity: Number(m.product.stocks.find((s) => s.warehouseId === m.warehouseId)?.quantity ?? 0),
      minimum: Number(m.quantity),
    }))
    .filter((row) => row.quantity < row.minimum)
    .sort((a, b) => a.name.localeCompare(b.name, "pl") || a.warehouse.localeCompare(b.warehouse, "pl"));

  return {
    date,
    completed,
    remaining,
    firstVisits,
    revenue: withRevenue
      ? billable.reduce((sum, a) => sum + (a.priceFinal ?? a.priceEstimate ?? a.service?.price ?? 0), 0)
      : null,
    shortages,
    expiring: lots.map((lot) => {
      const expiry = lot.expiryDate!.toISOString().slice(0, 10);
      return {
        lotId: lot.id,
        productId: lot.productId,
        name: lot.product.name,
        unit: unitLabel(lot.product),
        warehouse: lot.warehouse.name,
        batch: lot.batchNumber,
        quantity: Number(lot.quantity),
        expiry,
        expired: expiry < date,
      };
    }),
  };
}
