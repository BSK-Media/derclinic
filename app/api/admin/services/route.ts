import { NextResponse } from "next/server";
import { effectiveCategoryColors, findSimilarCategoryColor } from "@/lib/category-color";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  requireAuth,
  requireRole,
  requireStrictRole,
  scopedLocationWhere,
} from "@/lib/api-helpers";
import { describeEffectiveFrom, resolveEffectiveFrom } from "@/lib/percent-effective-from";
import { logAudit, diffFields } from "@/lib/audit";
import { formatPLNFromGrosze } from "@/lib/money";
import { resolveSettlementRange } from "@/lib/settlement-range";

const RESERVATION_SERVICE_NAME = "__DERCLINIC_REZERWACJA_CZASU__";

async function servicePatientsResponse(
  url: URL,
  serviceId: string,
  viewerRole: string,
  locationScopeId: string | null,
) {
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  const hasDateRange = Boolean(from || to);

  let startsAt: { gte: Date; lt: Date } | undefined;
  if (hasDateRange) {
    if (!from || !to) {
      return NextResponse.json(
        { ok: false, message: "Podaj pełny zakres dat" },
        { status: 400 },
      );
    }
    const rangeUrl = new URL(url);
    rangeUrl.searchParams.set("range", "custom");
    const resolved = resolveSettlementRange(rangeUrl);
    if (!resolved) {
      return NextResponse.json(
        { ok: false, message: "Niepoprawny zakres dat" },
        { status: 400 },
      );
    }
    startsAt = { gte: resolved.start, lt: resolved.end };
  }

  const service = await prisma.service.findUnique({
    where: { id: serviceId },
    select: { id: true },
  });
  if (!service) {
    return NextResponse.json(
      { ok: false, message: "Nie znaleziono usługi" },
      { status: 404 },
    );
  }

  const serviceAppointments = await prisma.appointment.findMany({
    where: {
      serviceId,
      status: "COMPLETED",
      approvalStatus: "APPROVED",
      deletedAt: null,
      startsAt,
      ...(locationScopeId ? { locationId: locationScopeId } : {}),
    },
    orderBy: { startsAt: "desc" },
    select: {
      patientId: true,
      startsAt: true,
      priceFinal: true,
      priceEstimate: true,
      patient: { select: { id: true, name: true, phone: true, email: true } },
    },
    take: 10000,
  });

  const patientsById = new Map<
    string,
    {
      id: string;
      name: string;
      phone: string | null;
      email: string | null;
      visitsCount: number;
      lastVisitAt: Date;
      totalSpentOnService: number;
    }
  >();

  for (const appointment of serviceAppointments) {
    const existing = patientsById.get(appointment.patientId);
    const appointmentValue =
      appointment.priceFinal ?? appointment.priceEstimate ?? 0;
    if (!existing) {
      patientsById.set(appointment.patientId, {
        ...appointment.patient,
        visitsCount: 1,
        lastVisitAt: appointment.startsAt,
        totalSpentOnService: appointmentValue,
      });
      continue;
    }
    existing.visitsCount += 1;
    existing.totalSpentOnService += appointmentValue;
    if (appointment.startsAt > existing.lastVisitAt)
      existing.lastVisitAt = appointment.startsAt;
  }

  const servicePatients = [...patientsById.values()];
  if (viewerRole !== "ADMIN" || servicePatients.length === 0) {
    return NextResponse.json({
      ok: true,
      viewerRole,
      patients: servicePatients.map((patient) => ({
        id: patient.id,
        name: patient.name,
        phone: patient.phone,
        email: patient.email,
        visitsCount: patient.visitsCount,
        lastVisitAt: patient.lastVisitAt,
      })),
    });
  }

  const clinicAppointments = await prisma.appointment.findMany({
    where: {
      patientId: { in: servicePatients.map((patient) => patient.id) },
      status: "COMPLETED",
      approvalStatus: "APPROVED",
      deletedAt: null,
      startsAt,
      ...(locationScopeId ? { locationId: locationScopeId } : {}),
    },
    select: { patientId: true, priceFinal: true, priceEstimate: true },
    take: 20000,
  });

  const clinicSpendByPatient = new Map<string, number>();
  for (const appointment of clinicAppointments) {
    clinicSpendByPatient.set(
      appointment.patientId,
      (clinicSpendByPatient.get(appointment.patientId) ?? 0) +
        (appointment.priceFinal ?? appointment.priceEstimate ?? 0),
    );
  }

  return NextResponse.json({
    ok: true,
    viewerRole,
    patients: servicePatients.map((patient) => ({
      ...patient,
      totalSpentClinic: clinicSpendByPatient.get(patient.id) ?? 0,
    })),
  });
}

export async function GET(req: Request) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = await requireRole(user!.role, ["ADMIN", "MANAGER", "RECEPTION"]);
  if (deny) return deny;

  const url = new URL(req.url);
  const patientsFor = url.searchParams.get("patientsFor");
  if (patientsFor)
    return servicePatientsResponse(
      url,
      patientsFor,
      user!.role,
      user!.locationScopeId,
    );

  const [services, products, specialists] = await Promise.all([
    prisma.service.findMany({
      where: { name: { not: RESERVATION_SERVICE_NAME }, isArchived: false },
      orderBy: { name: "asc" },
      include: {
        suggestedProducts: { include: { product: true } },
        specialistAssignments: { select: { specialistId: true } },
      },
    }),
    prisma.product.findMany({ orderBy: { name: "asc" } }),
    prisma.user.findMany({
      where: { role: "SPECIALIST", isArchived: false, ...scopedLocationWhere(user!) },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ]);

  return NextResponse.json({
    ok: true,
    viewerRole: user!.role,
    services,
    products,
    specialists,
  });
}

const UpdateSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().trim().min(2, "Podaj nazwę usługi").max(200).optional(),
    category: z.string().trim().max(120).nullable().optional(),
    categoryColor: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .nullable()
      .optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    durationMin: z.number().int().min(5).max(480).optional(),
    price: z.number().int().min(0).nullable().optional(),
    // Stały koszt eksploatacji zabiegu (grosze) i moment, od którego obowiązuje: "now" | "month" | "all" | "RRRR-MM-DD".
    operatingCost: z.number().int().min(0).max(100_000_000).optional(),
    operatingCostFrom: z.string().max(10).optional(),
  })
  .strict();

export async function PATCH(req: Request) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = requireStrictRole(user!.role, ["ADMIN", "MANAGER"]);
  if (deny) return deny;

  const json = await req.json().catch(() => null);
  const parsed = UpdateSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        message: parsed.error.issues[0]?.message ?? "Niepoprawne dane",
      },
      { status: 400 },
    );
  }

  const { id, operatingCostFrom, ...changes } = parsed.data;
  const costFrom = resolveEffectiveFrom(operatingCostFrom);
  if (costFrom === undefined) {
    return NextResponse.json({ ok: false, message: "Podaj poprawną datę (nie z przyszłości)" }, { status: 400 });
  }
  const existing = await prisma.service.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      category: true,
      categoryColor: true,
      description: true,
      durationMin: true,
      price: true,
      operatingCost: true,
    },
  });
  if (!existing) {
    return NextResponse.json(
      { ok: false, message: "Nie znaleziono usługi" },
      { status: 404 },
    );
  }

  if (
    changes.category !== undefined &&
    changes.category !== existing.category &&
    changes.categoryColor === undefined
  ) {
    const categoryTemplate = changes.category
      ? await prisma.service.findFirst({
          where: {
            id: { not: id },
            category: changes.category,
            categoryColor: { not: null },
            name: { not: RESERVATION_SERVICE_NAME },
          },
          orderBy: { updatedAt: "desc" },
          select: { categoryColor: true },
        })
      : null;
    changes.categoryColor = categoryTemplate?.categoryColor ?? null;
  }

  // Koszt eksploatacji działa od wybranego momentu: wizyty sprzed niego zachowują dotychczasową kwotę (zapisana na wizycie),
  // a wizyty od tego momentu liczą się nową, bieżącą kwotą z usługi — historia nie zmienia się po cichu.
  const service =
    changes.operatingCost !== undefined
      ? (
          await prisma.$transaction([
            prisma.appointment.updateMany({
              where: { serviceId: id, operatingCostAtUse: null, startsAt: { lt: costFrom ?? new Date() } },
              data: { operatingCostAtUse: existing.operatingCost },
            }),
            prisma.appointment.updateMany({
              where: { serviceId: id, startsAt: { gte: costFrom ?? new Date() } },
              data: { operatingCostAtUse: null },
            }),
            prisma.service.update({ where: { id }, data: changes }),
          ])
        )[2]
      : await prisma.service.update({ where: { id }, data: changes });
  const serviceChanges = diffFields(existing, {
    name: service.name,
    category: service.category,
    categoryColor: service.categoryColor,
    description: service.description,
    durationMin: service.durationMin,
    price: service.price,
    operatingCost: service.operatingCost,
  });
  const labels: Record<string, string> = {
    name: "nazwa",
    category: "kategoria",
    categoryColor: "kolor kategorii",
    description: "opis",
    durationMin: "czas trwania (min)",
    price: "cena",
    operatingCost: "koszt eksploatacji",
  };
  const parts = Object.entries(serviceChanges ?? {}).map(([key, change]) =>
    key === "description"
      ? "zmieniono opis"
      : key === "price"
        ? `cena: ${formatPLNFromGrosze(change.from as number | null)} → ${formatPLNFromGrosze(change.to as number | null)}`
        : key === "operatingCost"
          ? `koszt eksploatacji: ${formatPLNFromGrosze(change.from as number | null)} → ${formatPLNFromGrosze(change.to as number | null)} (${describeEffectiveFrom(costFrom)})`
        : `${labels[key] ?? key}: ${change.from ?? "—"} → ${change.to ?? "—"}`,
  );
  await logAudit({
    actorId: user!.id,
    action: "UPDATE",
    entity: "Service",
    entityId: service.id,
    summary: `Zmiana zabiegu „${existing.name}": ${parts.length ? parts.join("; ") : "bez zmian wartości"}`,
    data: { ...changes, changes: serviceChanges },
  });

  return NextResponse.json({ ok: true, service });
}

const CreateSchema = z.object({
  name: z.string().min(2),
  category: z.string().optional().nullable(),
  categoryColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional()
    .nullable(),
  description: z.string().optional().or(z.literal("")),
  durationMin: z.number().int().min(5).max(480).optional(),
  price: z.number().int().optional().nullable(),
  specialistIds: z.array(z.string().min(1)).optional(),
});

export async function POST(req: Request) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = await requireRole(user!.role, ["ADMIN", "MANAGER"]);
  if (deny) return deny;

  const json = await req.json().catch(() => null);
  const parsed = CreateSchema.safeParse(json);
  if (!parsed.success)
    return NextResponse.json(
      { ok: false, message: "Niepoprawne dane" },
      { status: 400 },
    );

  // Kolor należy do kategorii: usługa w istniejącej kategorii zawsze dostaje jej kolor
  // (przysłany kolor jest ignorowany); własny kolor ma sens tylko dla nowej kategorii.
  const categoryTemplate =
    parsed.data.category
      ? await prisma.service.findFirst({
          where: {
            category: parsed.data.category,
            categoryColor: { not: null },
            name: { not: RESERVATION_SERVICE_NAME },
          },
          orderBy: { updatedAt: "desc" },
          select: { categoryColor: true },
        })
      : null;

  if (parsed.data.category && !categoryTemplate && parsed.data.categoryColor) {
    // Nowa kategoria: kolor nie może być zbyt podobny do już używanych.
    const existing = await prisma.service.findMany({
      where: { category: { not: null }, name: { not: RESERVATION_SERVICE_NAME } },
      select: { category: true, categoryColor: true },
    });
    const similar = findSimilarCategoryColor(parsed.data.categoryColor, effectiveCategoryColors(existing));
    if (similar) {
      return NextResponse.json(
        { ok: false, message: `Ten kolor jest zbyt podobny do kategorii „${similar.name}”. Wybierz inny.` },
        { status: 400 },
      );
    }
  }

  const s = await prisma.service.create({
    data: {
      name: parsed.data.name,
      category: parsed.data.category ? parsed.data.category : null,
      categoryColor: categoryTemplate?.categoryColor ?? parsed.data.categoryColor ?? null,
      description: parsed.data.description ? parsed.data.description : null,
      durationMin: parsed.data.durationMin ?? 30,
      price: parsed.data.price ?? null,
    },
  });
  // Przypisanie usługi wskazanym specjalistom (tylko istniejącym, rola SPECIALIST)
  const specialistIds = [...new Set(parsed.data.specialistIds ?? [])];
  if (specialistIds.length > 0) {
    const validSpecialists = await prisma.user.findMany({
      where: { id: { in: specialistIds }, role: "SPECIALIST" },
      select: { id: true },
    });
    if (validSpecialists.length > 0) {
      await prisma.specialistService.createMany({
        data: validSpecialists.map((sp) => ({
          specialistId: sp.id,
          serviceId: s.id,
        })),
        skipDuplicates: true,
      });
    }
  }

  await logAudit({
    actorId: user!.id,
    action: "CREATE",
    entity: "Service",
    entityId: s.id,
    summary: `Nowy zabieg „${s.name}"${s.price !== null ? ` (cena ${formatPLNFromGrosze(s.price)})` : ""}`,
    data: { name: s.name, category: s.category, durationMin: s.durationMin, price: s.price, specialistIds },
  });

  return NextResponse.json({ ok: true, service: s });
}
