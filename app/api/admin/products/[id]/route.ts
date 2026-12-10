import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireAuth, requireRole, scopedLocationWhere } from "@/lib/api-helpers";
import { logAudit, diffFields } from "@/lib/audit";
import { formatPLNFromGrosze } from "@/lib/money";
import { VAT_RATE_VALUES, vatRateLabel } from "@/lib/vat";

const PatchSchema = z.object({
  name: z.string().min(2).optional(),
  sku: z.string().optional().or(z.literal("")).optional(),
  ean: z.string().optional().or(z.literal("")).optional(),
  unit: z.enum(["UNIT", "ML", "MG", "G", "AMPULE", "BOTOX_UNIT"]).optional(),
  customUnit: z.string().trim().max(60).optional().nullable(),
  manufacturer: z.string().optional().nullable(),
  catalogCategory: z.string().optional().nullable(),
  purchasePrice: z.number().int().optional().nullable(),
  salePrice: z.number().int().optional().nullable(),
  vatRate: z.enum(VAT_RATE_VALUES).optional(),
  isActive: z.boolean().optional(),
});

export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = await requireRole(user!.role, ["ADMIN", "MANAGER"]);
  if (deny) return deny;

  const product = await prisma.product.findUnique({
    where: { id: params.id },
    include: {
      stocks: { where: user!.locationScopeId ? { warehouse: { locationId: user!.locationScopeId } } : {}, include: { warehouse: true }, orderBy: { warehouse: { name: "asc" } } },
      lots: { where: user!.locationScopeId ? { warehouse: { locationId: user!.locationScopeId } } : {}, include: { warehouse: true }, orderBy: [{ expiryDate: "asc" }, { warehouse: { name: "asc" } }] },
      minimums: { where: user!.locationScopeId ? { warehouse: { locationId: user!.locationScopeId } } : {} },
      serviceSuggestions: {
        include: { service: { select: { id: true, name: true, category: true } } },
        orderBy: { service: { name: "asc" } },
      },
    },
  });

  if (!product) return NextResponse.json({ ok: false, message: "Nie znaleziono produktu" }, { status: 404 });

  // Katalog zabiegów do wyszukiwarki "dodaj zabieg do preparatu"
  const services = await prisma.service.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true, category: true },
  });

  const warehouses = await prisma.warehouse.findMany({
    where: scopedLocationWhere(user!),
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });

  return NextResponse.json({ ok: true, product, services, warehouses });
}

export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = await requireRole(user!.role, ["ADMIN", "MANAGER"]);
  if (deny) return deny;

  const json = await req.json().catch(() => null);
  const parsed = PatchSchema.safeParse(json);
  if (!parsed.success) return NextResponse.json({ ok: false, message: "Niepoprawne dane" }, { status: 400 });

  const before = await prisma.product.findUnique({
    where: { id: params.id },
    select: {
      name: true,
      sku: true,
      ean: true,
      unit: true,
      customUnit: true,
      manufacturer: true,
      catalogCategory: true,
      purchasePrice: true,
      salePrice: true,
      vatRate: true,
      isActive: true,
    },
  });

  const updated = await prisma.$transaction(async (tx) => {
    const product = await tx.product.update({
      where: { id: params.id },
      data: {
        name: parsed.data.name,
        sku: parsed.data.sku === undefined ? undefined : (parsed.data.sku ? parsed.data.sku : null),
        ean: parsed.data.ean === undefined ? undefined : (parsed.data.ean ? parsed.data.ean : null),
        unit: parsed.data.unit as any,
        customUnit: parsed.data.customUnit === undefined ? undefined : (parsed.data.customUnit || null),
        manufacturer: parsed.data.manufacturer === undefined ? undefined : parsed.data.manufacturer,
        catalogCategory: parsed.data.catalogCategory === undefined ? undefined : parsed.data.catalogCategory,
        purchasePrice: parsed.data.purchasePrice === undefined ? undefined : parsed.data.purchasePrice,
        salePrice: parsed.data.salePrice === undefined ? undefined : parsed.data.salePrice,
        vatRate: parsed.data.vatRate,
        isActive: parsed.data.isActive,
      },
    });

    if (parsed.data.unit !== undefined) {
      await tx.serviceSuggestedProduct.updateMany({
        where: { productId: params.id },
        data: { unit: parsed.data.unit as any },
      });
    }

    return product;
  });

  const changes = before
    ? diffFields(before, {
        name: updated.name,
        sku: updated.sku,
        ean: updated.ean,
        unit: updated.unit,
        customUnit: updated.customUnit,
        manufacturer: updated.manufacturer,
        catalogCategory: updated.catalogCategory,
        purchasePrice: updated.purchasePrice,
        salePrice: updated.salePrice,
        vatRate: updated.vatRate,
        isActive: updated.isActive,
      })
    : undefined;
  const labels: Record<string, string> = {
    name: "nazwa",
    sku: "SKU",
    ean: "EAN",
    unit: "jednostka",
    manufacturer: "producent",
    catalogCategory: "kategoria",
    purchasePrice: "cena zakupu",
    salePrice: "cena sprzedaży",
    vatRate: "stawka VAT",
    isActive: "aktywny",
  };
  const show = (key: string, value: unknown) =>
    typeof value === "number" && (key === "purchasePrice" || key === "salePrice")
      ? formatPLNFromGrosze(value)
      : key === "vatRate"
        ? vatRateLabel(String(value))
        : typeof value === "boolean"
          ? value
            ? "Tak"
            : "Nie"
          : value === null || value === undefined || value === ""
            ? "—"
            : String(value);
  const parts = Object.entries(changes ?? {}).map(
    ([key, change]) => `${labels[key] ?? key}: ${show(key, change.from)} → ${show(key, change.to)}`,
  );
  await logAudit({
    actorId: user!.id,
    action: "UPDATE",
    entity: "Product",
    entityId: updated.id,
    summary: `Zmiana produktu „${updated.name}": ${parts.length ? parts.join("; ") : "bez zmian wartości"}`,
    data: { changes },
  });

  return NextResponse.json({ ok: true, product: updated });
}

export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = await requireRole(user!.role, ["ADMIN", "MANAGER"]);
  if (deny) return deny;

  const target = await prisma.product.findUnique({
    where: { id: params.id },
    select: {
      name: true,
      sku: true,
      unit: true,
      customUnit: true,
      stocks: { select: { warehouse: { select: { locationId: true } } } },
    },
  });
  if (!target) return NextResponse.json({ ok: false, message: "Nie znaleziono produktu" }, { status: 404 });

  // Produkt jest wspólny dla wszystkich lokalizacji — pracownik ograniczony do
  // jednej lokalizacji nie usuwa produktu, który ma stany w innych.
  if (user!.locationScopeId && target.stocks.some((stock) => stock.warehouse.locationId !== user!.locationScopeId)) {
    return NextResponse.json(
      { ok: false, message: "Produkt ma stany w innych lokalizacjach — usunąć go może administrator." },
      { status: 403 },
    );
  }

  // Historia wizyt i sprzedaży musi pozostać spójna: produkt użyty w zabiegu lub
  // sprzedaży nie jest usuwany (można go ustawić jako nieaktywny). Wpisy
  // wewnętrzne (dodanie/odjęcie stanu) nie są taką historią.
  const [usedInVisitsOrSales, soldCount] = await Promise.all([
    prisma.consumption.count({ where: { productId: params.id, kind: { not: "INTERNAL" } } }),
    prisma.retailSaleItem.count({ where: { productId: params.id } }),
  ]);
  if (usedInVisitsOrSales > 0 || soldCount > 0) {
    return NextResponse.json(
      {
        ok: false,
        message:
          "Tego produktu nie można usunąć, bo był użyty przy wizytach lub sprzedaży (zniekształciłoby to historię). Ustaw go jako nieaktywny na karcie produktu.",
      },
      { status: 409 },
    );
  }

  await prisma.$transaction([
    prisma.consumption.deleteMany({ where: { productId: params.id, kind: "INTERNAL" } }),
    prisma.serviceSuggestedProduct.deleteMany({ where: { productId: params.id } }),
    prisma.product.delete({ where: { id: params.id } }),
  ]);
  await logAudit({
    actorId: user!.id,
    action: "DELETE",
    entity: "Product",
    entityId: params.id,
    summary: `Usunięcie produktu „${target.name}"`,
    data: { name: target.name, sku: target.sku, unit: target.unit },
  });

  return NextResponse.json({ ok: true });
}
