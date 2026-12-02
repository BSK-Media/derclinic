import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireAuth, requireStrictRole, scopedLocationWhere } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";

export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = requireStrictRole(user!.role, ["ADMIN", "MANAGER"]);
  if (deny) return deny;

  const specialist = await prisma.user.findFirst({
    where: { id: params.id, ...scopedLocationWhere(user!) },
    select: { id: true, name: true, locationId: true, warehouseAssignments: { select: { warehouseId: true } } },
  });
  if (!specialist) return NextResponse.json({ ok: false, message: "Nie znaleziono pracownika" }, { status: 404 });

  const warehouses = await prisma.warehouse.findMany({ where: { locationId: specialist.locationId }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const assignedIds = specialist.warehouseAssignments.map((a) => a.warehouseId);

  return NextResponse.json({ ok: true, warehouses, assignedIds });
}

const PutSchema = z.object({
  warehouseId: z.string().min(1),
  assigned: z.boolean(),
});

export async function PUT(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = requireStrictRole(user!.role, ["ADMIN", "MANAGER"]);
  if (deny) return deny;

  const json = await req.json().catch(() => null);
  const parsed = PutSchema.safeParse(json);
  if (!parsed.success) return NextResponse.json({ ok: false, message: "Niepoprawne dane" }, { status: 400 });

  const [specialist, warehouse] = await Promise.all([
    prisma.user.findFirst({ where: { id: params.id, ...scopedLocationWhere(user!) }, select: { id: true, locationId: true } }),
    prisma.warehouse.findFirst({ where: { id: parsed.data.warehouseId, ...scopedLocationWhere(user!) }, select: { id: true, locationId: true } }),
  ]);
  if (!specialist) return NextResponse.json({ ok: false, message: "Nie znaleziono pracownika" }, { status: 404 });
  if (!warehouse) return NextResponse.json({ ok: false, message: "Nie znaleziono magazynu" }, { status: 404 });
  if (warehouse.locationId !== specialist.locationId) {
    return NextResponse.json({ ok: false, message: "Magazyn i pracownik muszą należeć do tej samej lokalizacji" }, { status: 400 });
  }

  if (parsed.data.assigned) {
    await prisma.specialistWarehouse.upsert({
      where: { specialistId_warehouseId: { specialistId: specialist.id, warehouseId: warehouse.id } },
      update: {},
      create: { specialistId: specialist.id, warehouseId: warehouse.id },
    });
  } else {
    await prisma.specialistWarehouse.deleteMany({
      where: { specialistId: specialist.id, warehouseId: warehouse.id },
    });
  }

  await logAudit({
    actorId: user!.id,
    action: "UPDATE",
    entity: "SpecialistWarehouse",
    entityId: `${specialist.id}:${warehouse.id}`,
    data: { assigned: parsed.data.assigned },
  });

  return NextResponse.json({ ok: true });
}
