import { isAdminLike } from "@/lib/roles";
import { logRecordAccess } from "@/lib/access-log";
import { recordNoteVersion } from "@/lib/note-versions";
import { packageProblem, visitBenefits, voucherProblem } from "@/lib/visit-benefits";
import { suggestLotsByProduct } from "@/lib/lot-allocation";
import { NextResponse, after } from "next/server";
import {
  appBaseUrl,
  notifyAppointmentCanceled,
  notifyAppointmentChanged,
} from "@/lib/email-notifications";
import { PATIENT_PUBLIC_SELECT } from "@/lib/patient-select";
import { bookingWarnings, FREEING_STATUSES, roomOptions } from "@/lib/rooms-server";
import { z } from "zod";
import { FREE_REASONS } from "@/lib/free-visit";
import { prisma } from "@/lib/db";
import {
  requireAuth,
  requireRole,
  requireStrictRole,
  scopedLocationWhere,
} from "@/lib/api-helpers";
import { logAudit, diffFields, formatWarsaw } from "@/lib/audit";
import { trackAppointmentUpdate } from "@/lib/booking-block";
import {
  APPOINTMENT_AUDIT_FIELDS,
  appointmentSnapshot,
  describeAppointmentChanges,
} from "@/lib/audit-appointment";

export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = await requireRole(user!.role, ["ADMIN", "MANAGER", "RECEPTION", "SPECIALIST"]);
  if (deny) return deny;

  const appt = await prisma.appointment.findFirst({
    where: {
      id: params.id,
      ...(user!.role === "SPECIALIST"
        ? { specialistId: user!.id }
        : scopedLocationWhere(user!)),
    },
    include: {
      patient: { select: PATIENT_PUBLIC_SELECT },
      specialist: {
        select: { id: true, name: true, login: true, payoutPercent: true },
      },
      service: {
        include: { suggestedProducts: { include: { product: true } } },
      },
      consumptions: {
        include: {
          product: true,
          warehouse: true,
          createdBy: { select: { name: true, login: true } },
        },
      },
      payments: true,
      room: { select: { id: true, name: true } },
    },
  });

  if (!appt || appt.deletedAt) {
    return NextResponse.json(
      { ok: false, message: "Nie znaleziono" },
      { status: 404 },
    );
  }

  // Do każdego sugerowanego preparatu: partie w kolejności użycia (najkrótszy termin pierwszy).
  const lotSuggestions = await suggestLotsByProduct(
    prisma,
    (appt.service?.suggestedProducts ?? []).map((sp) => sp.productId),
    appt.locationId,
  );
  const apptWithLots = {
    ...appt,
    service: appt.service
      ? {
          ...appt.service,
          suggestedProducts: appt.service.suggestedProducts.map((sp) => ({
            ...sp,
            lots: lotSuggestions.get(sp.productId) ?? [],
          })),
        }
      : appt.service,
  };

  await logRecordAccess({
    actorId: user!.id,
    entity: "Appointment",
    entityId: appt.id,
    summary: `Otwarcie karty wizyty (${appt.patient.name})`,
  });

  const [products, warehouses, services, specialistAssignments, stocks] =
    await Promise.all([
      prisma.product.findMany({ orderBy: { name: "asc" } }),
      prisma.warehouse.findMany({
        where: { locationId: appt.locationId },
        orderBy: { name: "asc" },
      }),
      // Usługi archiwalne nie są do wyboru, ale usługa tej wizyty zostaje na liście.
      prisma.service.findMany({ where: { OR: [{ isArchived: false }, { id: appt.serviceId }] }, orderBy: { name: "asc" } }),
      appt.specialistId
        ? prisma.specialistService.findMany({
            where: { specialistId: appt.specialistId },
            select: { serviceId: true },
          })
        : Promise.resolve([] as { serviceId: string }[]),
      // Stany preparatów w magazynach lokalizacji — okno zużycia podpowiada magazyn, w którym jest preparat.
      prisma.stock.findMany({
        where: { warehouse: { locationId: appt.locationId }, quantity: { gt: 0 } },
        select: { productId: true, warehouseId: true, quantity: true },
      }),
    ]);

  // Specjaliści, na których można przenieść wizytę: aktywni, z tej samej lokalizacji. Przy każdym informacja, czy mają
  // przypisaną usługę tej wizyty i czy są zajęci w jej terminie.
  const candidateSpecialists = await prisma.user.findMany({
    where: { role: "SPECIALIST", locationId: appt.locationId, disabledAt: null, isArchived: false },
    orderBy: { name: "asc" },
    select: { id: true, name: true, assignedServices: { where: { serviceId: appt.serviceId }, select: { serviceId: true } } },
  });
  const busyRows = candidateSpecialists.length
    ? await prisma.appointment.findMany({
        where: {
          specialistId: { in: candidateSpecialists.map((c) => c.id) },
          deletedAt: null,
          status: { in: ["SCHEDULED", "COMPLETED"] },
          id: { not: appt.id },
          startsAt: { lt: appt.endsAt },
          endsAt: { gt: appt.startsAt },
        },
        select: { specialistId: true },
      })
    : [];
  const busyIds = new Set(busyRows.map((row) => row.specialistId));
  const specialistOptions = candidateSpecialists
    .map((c) => ({ id: c.id, name: c.name, assignedToService: c.assignedServices.length > 0, busy: busyIds.has(c.id) }));
  // Obecny specjalista zawsze na liście (także gdy konto jest już archiwalne albo wyłączone).
  if (!specialistOptions.some((o) => o.id === appt.specialistId)) {
    specialistOptions.unshift({ id: appt.specialistId, name: appt.specialist.name, assignedToService: true, busy: false });
  }

  // Vouchery i pakiety, którymi można rozliczyć tę wizytę (aktywne, z saldem). Wliczamy też te już użyte przy tej
  // wizycie, żeby dało się je zmienić. Inne (np. pakiet anonimowy kupiony przez kogoś innego) odszukuje się kodem.
  const benefits = await visitBenefits(prisma, { id: appt.id, patientId: appt.patientId, serviceId: appt.serviceId });
  const usableVouchers = benefits.vouchers.filter((v) => !voucherProblem(v));
  const usablePackages = benefits.packages.filter((p) => !packageProblem(p));

  const { options: roomChoices } = await roomOptions(prisma, {
    locationId: appt.locationId,
    specialistId: appt.specialistId,
    serviceId: appt.serviceId,
    startsAt: appt.startsAt,
    endsAt: appt.endsAt,
    excludeAppointmentId: appt.id,
  });

  return NextResponse.json({
    ok: true,
    roomOptions: roomChoices,
    appointment: apptWithLots,
    patientVouchers: usableVouchers,
    patientPackages: usablePackages,
    // Opis płatności voucherem/pakietem (kod i tytuł) do tabeli płatności na karcie wizyty.
    paymentRefs: Object.fromEntries(
      appt.payments.flatMap((p) => {
        const voucher = p.voucherId ? benefits.vouchers.find((v) => v.id === p.voucherId) : null;
        const pack = p.patientPackageId ? benefits.packages.find((x) => x.id === p.patientPackageId) : null;
        if (voucher) return [[p.id, `${voucher.code} · ${voucher.title}`]];
        if (pack) return [[p.id, `${pack.code} · ${pack.title} (zabiegów: ${p.packageSessions ?? 1})`]];
        return [];
      }),
    ),
    specialistOptions,
    products,
    warehouses,
    services,
    stocks,
    specialistServiceIds: specialistAssignments.map(
      (a: { serviceId: string }) => a.serviceId,
    ),
    viewerRole: user!.role,
  });
}

const PatchSchema = z.object({
  status: z.enum(["SCHEDULED", "COMPLETED", "CANCELED", "NO_SHOW"]).optional(),
  priceFinal: z.number().int().optional().nullable(),
  // Zabieg nieodpłatny (null = cofnięcie oznaczenia).
  free: z
    .object({ reason: z.enum(FREE_REASONS), note: z.string().trim().max(300).optional().default("") })
    .nullable()
    .optional(),
  priceEstimate: z.number().int().optional().nullable(),
  note: z.string().optional().or(z.literal("")),
  startsAt: z.string().datetime({ offset: true }).optional(),
  endsAt: z.string().datetime({ offset: true }).optional(),
  specialistId: z.string().min(1).optional(),
  // Zmiana usługi — dozwolona tylko dla wizyt o statusie Zaplanowana
  serviceId: z.string().min(1).optional(),
  // Ręczny wybór gabinetu (null = bez gabinetu).
  roomId: z.string().min(1).nullable().optional(),
  // Personel potwierdził zmianę mimo ostrzeżeń o kolizji.
  force: z.boolean().optional(),
  // Z czyjej inicjatywy odwołano / przełożono wizytę (domyślnie pacjenta).
  changeInitiator: z.enum(["PATIENT", "CLINIC"]).optional(),
});

const DeleteSchema = z.object({
  reason: z.string().trim().max(500).optional().default(""),
});

export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = requireStrictRole(user!.role, ["ADMIN", "MANAGER", "RECEPTION"]);
  if (deny) return deny;

  const json = await req.json().catch(() => null);
  const parsed = PatchSchema.safeParse(json);
  if (!parsed.success)
    return NextResponse.json(
      { ok: false, message: "Niepoprawne dane" },
      { status: 400 },
    );

  const existing = await prisma.appointment.findFirst({
    where: { id: params.id, ...scopedLocationWhere(user!) },
    select: {
      id: true,
      patientId: true,
      specialistId: true,
      locationId: true,
      serviceId: true,
      startsAt: true,
      endsAt: true,
      status: true,
      priceFinal: true,
      priceEstimate: true,
      note: true,
      freeReason: true,
      freeNote: true,
      _count: { select: { payments: true } },
      deletedAt: true,
      roomId: true,
      roomManual: true,
      patient: { select: { name: true } },
      service: { select: { name: true } },
    },
  });
  if (!existing || existing.deletedAt)
    return NextResponse.json(
      { ok: false, message: "Nie znaleziono" },
      { status: 404 },
    );

  if (
    parsed.data.specialistId &&
    parsed.data.specialistId !== existing.specialistId
  ) {
    const specialist = await prisma.user.findFirst({
      where: {
        id: parsed.data.specialistId,
        role: "SPECIALIST",
        locationId: existing.locationId,
      },
      select: { id: true },
    });
    if (!specialist) {
      return NextResponse.json(
        {
          ok: false,
          message: "Wybrany specjalista nie pracuje w tej lokalizacji.",
        },
        { status: 400 },
      );
    }
  }

  const free = parsed.data.free;
  if (free && existing._count.payments > 0) {
    return NextResponse.json({ ok: false, message: "Wizyta ma już płatność — usuń ją przed oznaczeniem zabiegu jako nieodpłatnego." }, { status: 400 });
  }
  if (free?.reason === "OTHER" && free.note.length < 3) {
    return NextResponse.json({ ok: false, message: "Opisz krótko powód nieodpłatnego zabiegu." }, { status: 400 });
  }
  const staysFree = free === undefined ? Boolean(existing.freeReason) : free !== null;

  // Zmiana usługi — tylko gdy wizyta ma status Zaplanowana
  let serviceChange: { serviceId: string; price: number | null } | null = null;
  if (
    parsed.data.serviceId !== undefined &&
    parsed.data.serviceId !== existing.serviceId
  ) {
    if (existing.status !== "SCHEDULED") {
      return NextResponse.json(
        {
          ok: false,
          message:
            "Usługę można zmienić tylko dla wizyty o statusie Zaplanowana.",
        },
        { status: 400 },
      );
    }
    const newService = await prisma.service.findUnique({
      where: { id: parsed.data.serviceId },
      select: { id: true, price: true },
    });
    if (!newService) {
      return NextResponse.json(
        { ok: false, message: "Nie znaleziono wybranej usługi" },
        { status: 400 },
      );
    }
    serviceChange = { serviceId: newService.id, price: newService.price };
  }

  const newStarts = parsed.data.startsAt
    ? new Date(parsed.data.startsAt)
    : undefined;
  const newEnds = parsed.data.endsAt ? new Date(parsed.data.endsAt) : undefined;
  if (newStarts && newEnds && newEnds <= newStarts) {
    return NextResponse.json(
      { ok: false, message: "Koniec wizyty musi być po jej rozpoczęciu." },
      { status: 400 },
    );
  }

  const now = new Date();
  const finalStartsAt = newStarts ?? existing.startsAt;
  if (
    parsed.data.status === "SCHEDULED" &&
    (existing.startsAt.getTime() <= now.getTime() ||
      finalStartsAt.getTime() <= now.getTime())
  ) {
    return NextResponse.json(
      {
        ok: false,
        message:
          "Minęła godzina rozpoczęcia wizyty. Wybierz status: Zakończona, Odwołana albo Nieobecność pacjenta.",
      },
      { status: 400 },
    );
  }

  // Gabinet i kolizje — tylko gdy zmienia się coś, co wpływa na zajętość.
  const finalEndsAt = newEnds ?? existing.endsAt;
  const finalSpecialistId = parsed.data.specialistId ?? existing.specialistId;
  const finalServiceId = serviceChange?.serviceId ?? existing.serviceId;
  const finalStatus = parsed.data.status ?? existing.status;
  const frees = (status: string) => (FREEING_STATUSES as readonly string[]).includes(status);
  const slotChanged =
    finalStartsAt.getTime() !== existing.startsAt.getTime() ||
    finalEndsAt.getTime() !== existing.endsAt.getTime() ||
    finalSpecialistId !== existing.specialistId ||
    finalServiceId !== existing.serviceId ||
    (frees(existing.status) && !frees(finalStatus));
  const roomChosen = parsed.data.roomId !== undefined && parsed.data.roomId !== existing.roomId;
  let roomId = existing.roomId;
  if (!frees(finalStatus) && (slotChanged || roomChosen)) {
    const roomQuery = {
      locationId: existing.locationId,
      specialistId: finalSpecialistId,
      serviceId: finalServiceId,
      startsAt: finalStartsAt,
      endsAt: finalEndsAt,
      excludeAppointmentId: existing.id,
    };
    const { options: rooms, suggestedId } = await roomOptions(prisma, roomQuery);
    if (roomChosen) {
      roomId = parsed.data.roomId ?? null;
      if (roomId && !rooms.some((r) => r.id === roomId)) {
        return NextResponse.json({ ok: false, message: "Wybrany gabinet nie jest dostępny w tej lokalizacji" }, { status: 400 });
      }
    } else if (!existing.roomManual && finalStartsAt.getTime() > now.getTime()) {
      roomId = suggestedId;
    }
    if (!parsed.data.force) {
      const warnings = await bookingWarnings(prisma, { ...roomQuery, roomId });
      if (warnings.length) {
        return NextResponse.json(
          { ok: false, needsConfirm: true, warnings, message: warnings.join(" ") },
          { status: 409 },
        );
      }
    }
  }

  const appt = await prisma.appointment.update({
    where: { id: params.id },
    data: {
      roomId,
      roomManual: roomChosen ? true : undefined,
      status: parsed.data.status as any,
      ...(parsed.data.status !== undefined &&
      parsed.data.status !== existing.status
        ? {
            approvalStatus: "PENDING" as const,
            approvedAt: null,
            approvedById: null,
            rejectionReason: null,
          }
        : {}),
      // Zabieg nieodpłatny ma zawsze cenę 0 zł.
      priceFinal: staysFree ? 0 : parsed.data.priceFinal,
      freeReason: free === undefined ? undefined : (free?.reason ?? null),
      freeNote: free === undefined ? undefined : free?.note || null,
      priceEstimate:
        !isAdminLike(user!.role) || parsed.data.priceEstimate === undefined
          ? undefined
          : parsed.data.priceEstimate,
      note:
        parsed.data.note === undefined
          ? undefined
          : parsed.data.note
            ? parsed.data.note
            : null,
      startsAt: newStarts,
      endsAt: newEnds,
      specialistId: parsed.data.specialistId,
      // Przy zmianie usługi aktualizujemy też cenę standardową (orientacyjną)
      // i czyścimy ewentualną niestandardową nazwę usługi.
      ...(serviceChange
        ? {
            serviceId: serviceChange.serviceId,
            customServiceName: null,
            priceEstimate: serviceChange.price,
          }
        : {}),
    },
  });

  if (parsed.data.note !== undefined) {
    await recordNoteVersion(prisma, "APPOINTMENT", appt.id, existing.note, parsed.data.note || null, user!.id);
  }

  // Stan przed i po — żeby dało się odpowiedzieć "kto zmienił z czego na co".
  const changes = diffFields(
    appointmentSnapshot(existing),
    appointmentSnapshot(appt),
    APPOINTMENT_AUDIT_FIELDS,
  );
  await logAudit({
    actorId: user!.id,
    action: "UPDATE",
    entity: "Appointment",
    entityId: appt.id,
    summary: `${changes?.status ? "Zmiana statusu wizyty" : "Zmiana wizyty"} ${existing.patient.name} · ${existing.service.name} (${formatWarsaw(existing.startsAt)}): ${describeAppointmentChanges(changes)}`,
    data: {
      ...parsed.data,
      roomId: appt.roomId,
      patient: existing.patient.name,
      changes,
      // zmiana statusu zeruje decyzję o akceptacji wizyty
      approvalReset: changes?.status ? true : undefined,
    },
  });

  await trackAppointmentUpdate({
    before: existing,
    after: appt,
    initiator: parsed.data.changeInitiator,
    actorId: user!.id,
  });

  // E-mail do klienta: odwołanie albo zmiana terminu/specjalisty (po odpowiedzi).
  const baseUrl = appBaseUrl(req);
  if (appt.status === "CANCELED" && existing.status !== "CANCELED") {
    after(() => notifyAppointmentCanceled(appt.id, { baseUrl }));
  } else if (
    appt.startsAt.getTime() !== existing.startsAt.getTime() ||
    appt.specialistId !== existing.specialistId
  ) {
    after(() => notifyAppointmentChanged(appt.id, { previousStartsAt: existing.startsAt, baseUrl }));
  }

  return NextResponse.json({ ok: true, appointment: appt });
}

export async function DELETE(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = requireStrictRole(user!.role, ["ADMIN", "MANAGER", "RECEPTION"]);
  if (deny) return deny;

  const json = await req.json().catch(() => null);
  const parsed = DeleteSchema.safeParse(json ?? {});
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        message: parsed.error.issues[0]?.message ?? "Niepoprawne dane",
      },
      { status: 400 },
    );
  }

  const existing = await prisma.appointment.findFirst({
    where: { id: params.id, ...scopedLocationWhere(user!) },
    select: {
      id: true,
      deletedAt: true,
      startsAt: true,
      patient: { select: { name: true } },
      service: { select: { name: true } },
    },
  });
  if (!existing) {
    return NextResponse.json(
      { ok: false, message: "Nie znaleziono wizyty" },
      { status: 404 },
    );
  }
  if (existing.deletedAt) {
    return NextResponse.json(
      { ok: false, message: "Ta wizyta znajduje się już w usuniętych" },
      { status: 409 },
    );
  }

  const isReservation =
    existing.service.name === "__DERCLINIC_REZERWACJA_CZASU__";

  if (isReservation) {
    await prisma.appointment.delete({ where: { id: existing.id } });

    await logAudit({
      actorId: user!.id,
      action: "DELETE",
      entity: "Appointment",
      entityId: existing.id,
      summary: `Trwałe usunięcie rezerwacji czasu (blokady terminu) z ${formatWarsaw(existing.startsAt)}`,
      data: { permanent: true, reservation: true, startsAt: existing.startsAt },
    });

    return NextResponse.json({ ok: true, permanentlyDeleted: true });
  }

  if (parsed.data.reason.length < 3) {
    return NextResponse.json(
      { ok: false, message: "Podaj powód usunięcia wizyty" },
      { status: 400 },
    );
  }

  const deletedAt = new Date();
  const appointment = await prisma.appointment.update({
    where: { id: params.id },
    data: {
      deletedAt,
      deletedById: user!.id,
      deletionReason: parsed.data.reason,
    },
  });

  await logAudit({
    actorId: user!.id,
    action: "DELETE",
    entity: "Appointment",
    entityId: appointment.id,
    summary: `Usunięcie wizyty ${existing.patient.name} · ${existing.service.name} (${formatWarsaw(existing.startsAt)}); powód: ${parsed.data.reason}`,
    data: {
      softDelete: true,
      deletedAt,
      deletionReason: parsed.data.reason,
      patient: existing.patient.name,
      service: existing.service.name,
      startsAt: existing.startsAt,
    },
  });

  return NextResponse.json({ ok: true, appointment });
}
