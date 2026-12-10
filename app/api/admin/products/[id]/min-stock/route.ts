import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireAuth, requireRole, scopedLocationWhere } from "@/lib/api-helpers";
import { isAdminLike } from "@/lib/roles";
import { logAudit } from "@/lib/audit";

const Schema = z.object({
  entries: z.array(z.object({ warehouseId: z.string(), quantity: z.number().min(0).max(1_000_000).nullable() })).max(500),
});

/** Zapis minimalnych stanów produktu; quantity = null usuwa minimum. */
export async function PUT(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = await requireRole(user!.role, ["ADMIN", "MANAGER"]);
  if (deny) return deny;
  // requireRole przepuszcza po uprawnieniu zakładki, a minimum ustawia tylko admin i manager.
  if (!isAdminLike(user!.role)) {
    return NextResponse.json({ ok: false, message: "Minimum ustawia administrator lub manager." }, { status: 403 });
  }

  const parsed = Schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, message: "Niepoprawne dane" }, { status: 400 });

  const product = await prisma.product.findUnique({ where: { id: params.id }, select: { id: true, name: true } });
  if (!product) return NextResponse.json({ ok: false, message: "Nie znaleziono produktu" }, { status: 404 });

  const warehouses = await prisma.warehouse.findMany({ where: scopedLocationWhere(user!), select: { id: true, name: true } });
  const names = new Map<string, string>(warehouses.map((w: { id: string; name: string }) => [w.id, w.name]));
  if (parsed.data.entries.some((e) => !names.has(e.warehouseId))) {
    return NextResponse.json({ ok: false, message: "Brak dostępu do magazynu" }, { status: 403 });
  }

  await prisma.$transaction(
    parsed.data.entries.map(({ warehouseId, quantity }) =>
      quantity === null
        ? prisma.stockMinimum.deleteMany({ where: { productId: params.id, warehouseId } })
        : prisma.stockMinimum.upsert({
            where: { productId_warehouseId: { productId: params.id, warehouseId } },
            create: { productId: params.id, warehouseId, quantity },
            update: { quantity },
          }),
    ),
  );

  await logAudit({
    actorId: user!.id,
    action: "UPDATE",
    entity: "Product",
    entityId: product.id,
    summary: `Minimalny stan produktu „${product.name}": ${parsed.data.entries
      .map((e) => `${names.get(e.warehouseId)}: ${e.quantity ?? "brak"}`)
      .join("; ")}`,
    data: { entries: parsed.data.entries },
  });

  return NextResponse.json({ ok: true });
}
