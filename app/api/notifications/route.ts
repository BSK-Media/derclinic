import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireAuth } from "@/lib/api-helpers";
import { resolveStaffNames } from "@/lib/audit";
import { chatSenderLabel } from "@/lib/chat";

const TIME_ZONE = "Europe/Warsaw";
const NOTIFICATIONS_DAYS = 30;
const NOTIFICATIONS_LIMIT = 20;
const READ_NOTIFICATION_VISIBLE_MS = 24 * 60 * 60 * 1000;

type NotificationKind = "new" | "changed" | "canceled" | "approved" | "rejected" | "message";

type NotificationItem = {
  id: string;
  kind: NotificationKind;
  title: string;
  description: string;
  createdAt: Date;
  appointmentId?: string;
  href?: string;
};

const DATA_CHANGE_FIELD_LABELS: Record<string, string> = {
  NAME: "Imię i nazwisko",
  PHONE: "Telefon",
  EMAIL: "E-mail",
};

const DATE_FORMATTER = new Intl.DateTimeFormat("pl-PL", {
  timeZone: TIME_ZONE,
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
});

const TIME_FORMATTER = new Intl.DateTimeFormat("pl-PL", {
  timeZone: TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
});

const MarkReadSchema = z.object({
  notificationId: z.string().min(1).max(200),
  read: z.boolean().optional().default(true),
});

function serviceName(appointment: { customServiceName: string | null; service: { name: string } }) {
  return appointment.customServiceName || appointment.service.name;
}

// Powiadomienia dla recepcji/admina — oczekujące prośby pacjentów o zmianę
// danych kontaktowych (patrz PatientDataChangeRequest), a dla administratora
// także alerty bezpieczeństwa.
async function getAdminNotifications(
  includeSecurityAlerts: boolean,
  // null = bez powiadomień o płatnościach; "all" = wszystkie lokalizacje; inaczej id lokalizacji (manager).
  paymentsScope: string | null,
  // null = wszystkie lokalizacje (administrator); inaczej tylko wizyty z tej lokalizacji.
  locationId: string | null,
): Promise<NotificationItem[]> {
  const pending = await prisma.patientDataChangeRequest.findMany({
    where: { status: "PENDING" },
    orderBy: { createdAt: "desc" },
    take: NOTIFICATIONS_LIMIT,
    include: { patient: { select: { name: true } } },
  });

  const requests: NotificationItem[] = pending.map((request) => ({
    id: `data-change-${request.id}`,
    kind: "message",
    title: "Prośba o zmianę danych",
    description: `${request.patient.name} — ${DATA_CHANGE_FIELD_LABELS[request.field] ?? request.field}: „${request.newValue}”`,
    createdAt: request.createdAt,
    href: "/admin/patients/data-change-requests",
  }));

  const pendingImageConsent = await prisma.imageConsentRevocationRequest.findMany({
    where: { status: "PENDING" },
    orderBy: { createdAt: "desc" },
    take: NOTIFICATIONS_LIMIT,
    include: {
      patient: { select: { name: true } },
      appointment: { select: { customServiceName: true, service: { select: { name: true } } } },
    },
  });
  const imageConsentRequests: NotificationItem[] = pendingImageConsent.map((request) => ({
    id: `image-consent-${request.id}`,
    kind: "message",
    title: "Prośba o cofnięcie zgody na wizerunek",
    description: `${request.patient.name} — ${serviceName(request.appointment)}`,
    createdAt: request.createdAt,
    href: "/admin/patients/image-consent-requests",
  }));

  // Zgoda na wizerunek udzielona albo cofnięta przez pacjenta w panelu klienta (po złożeniu
  // rezerwacji) — samo powiadomienie w aplikacji, bez e-maila.
  const imageConsentChanges = await prisma.imageConsentChange.findMany({
    where: {
      createdAt: { gte: new Date(Date.now() - NOTIFICATIONS_DAYS * 24 * 60 * 60 * 1000) },
      ...(locationId ? { appointment: { locationId } } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: NOTIFICATIONS_LIMIT,
    include: {
      patient: { select: { name: true } },
      appointment: { select: { customServiceName: true, service: { select: { name: true } } } },
    },
  });
  const imageConsentChangeNotifications: NotificationItem[] = imageConsentChanges.map((change) => ({
    id: `image-consent-change-${change.id}`,
    kind: "message",
    title: change.granted ? "Zgoda na wizerunek udzielona" : "Zgoda na wizerunek cofnięta",
    description: `${change.patient.name} — ${serviceName(change.appointment)}`,
    createdAt: change.createdAt,
    href: `/admin/appointments/${change.appointmentId}`,
  }));

  // Propozycje blokad rezerwacji online (limity odwołań / przełożeń / nieobecności) — decyduje pracownik.
  const blockProposals = await prisma.patientBookingBlock.findMany({
    where: { status: "PROPOSED", ...(locationId ? { patient: { locationId } } : {}) },
    orderBy: { createdAt: "desc" },
    take: NOTIFICATIONS_LIMIT,
    include: { patient: { select: { id: true, name: true } } },
  });
  const blockProposalNotifications: NotificationItem[] = blockProposals.map((proposal) => ({
    id: `booking-block-${proposal.id}`,
    kind: "message",
    title: "Propozycja blokady rezerwacji online",
    description: `${proposal.patient.name} — ${proposal.reason}`,
    createdAt: proposal.createdAt,
    href: `/admin/patients/${proposal.patient.id}`,
  }));

  // Płatności zgłoszone przez klientów (BLIK / przelew) — potwierdzają admin i manager.
  const pendingPayments = paymentsScope
    ? await prisma.paymentRequest.findMany({
        where: {
          status: "CLAIMED",
          ...(paymentsScope === "all" ? {} : { appointment: { locationId: paymentsScope } }),
        },
        orderBy: { claimedAt: "desc" },
        take: NOTIFICATIONS_LIMIT,
        select: {
          id: true,
          amount: true,
          reference: true,
          claimedAt: true,
          createdAt: true,
          appointment: { select: { patient: { select: { name: true } } } },
        },
      })
    : [];
  const paymentNotifications: NotificationItem[] = pendingPayments.map((request) => ({
    id: `payment-${request.id}`,
    kind: "message",
    title: "Płatność do potwierdzenia",
    description: `${request.appointment.patient.name} — ${(request.amount / 100).toFixed(2).replace(".", ",")} zł, tytuł ${request.reference}`,
    createdAt: request.claimedAt ?? request.createdAt,
    href: "/admin/payments",
  }));

  // Alerty bezpieczeństwa z ostatnich 7 dni (audyt F-04/F-05): reset MFA,
  // blokady po przekroczeniu limitu prób logowania / kodów.
  const securityEvents = !includeSecurityAlerts ? [] : await prisma.auditLog.findMany({
    where: {
      action: { in: ["MFA_RESET", "RATE_LIMITED"] },
      createdAt: { gte: new Date(Date.now() - SECURITY_ALERT_DAYS * 24 * 60 * 60 * 1000) },
    },
    orderBy: { createdAt: "desc" },
    take: NOTIFICATIONS_LIMIT,
    select: { id: true, action: true, summary: true, createdAt: true },
  });
  const alerts: NotificationItem[] = securityEvents.map((event) => ({
    id: `security-${event.id}`,
    kind: "message",
    title: event.action === "MFA_RESET" ? "Alert: reset logowania dwuskładnikowego" : "Alert: zablokowano kolejne próby",
    description: event.summary ?? "",
    createdAt: event.createdAt,
    href: "/admin/logs",
  }));

  return [...alerts, ...requests, ...imageConsentRequests, ...imageConsentChangeNotifications, ...paymentNotifications, ...blockProposalNotifications]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, NOTIFICATIONS_LIMIT);
}

const SECURITY_ALERT_DAYS = 7;

async function getSpecialistNotifications(specialistId: string, locationId: string) {
  const notificationsFrom = new Date(Date.now() - NOTIFICATIONS_DAYS * 24 * 60 * 60 * 1000);

  const recentAppointments = await prisma.appointment.findMany({
    where: {
      specialistId,
      locationId,
      deletedAt: null,
      OR: [{ createdAt: { gte: notificationsFrom } }, { updatedAt: { gte: notificationsFrom } }],
    },
    select: {
      id: true,
      createdAt: true,
      updatedAt: true,
      startsAt: true,
      status: true,
      approvalStatus: true,
      customServiceName: true,
      patient: { select: { name: true } },
      service: { select: { name: true } },
    },
  });

  const appointmentById = new Map(
    recentAppointments.map((appointment) => [appointment.id, appointment]),
  );
  const auditConditions: Prisma.AuditLogWhereInput[] = [
    { entity: "SpecialistMessage", entityId: specialistId },
  ];
  if (recentAppointments.length > 0) {
    auditConditions.push({
      entity: { in: ["Appointment", "AppointmentApproval"] },
      entityId: { in: recentAppointments.map((appointment) => appointment.id) },
    });
  }

  const auditLogs = await prisma.auditLog.findMany({
    where: {
      createdAt: { gte: notificationsFrom },
      // wpisy bez konta pracownika (gość) mają actorId = null — samo "not" w SQL
      // pomijałoby NULL, więc uwzględniamy je jawnie
      AND: [{ OR: [{ actorId: null }, { actorId: { not: specialistId } }] }, { OR: auditConditions }],
    },
    orderBy: { createdAt: "desc" },
    take: 30,
  });
  const staffNames = await resolveStaffNames(
    auditLogs.filter((log) => !log.actorName).map((log) => log.actorId),
  );
  const actorNameOf = (log: { actorName: string | null; actorId: string | null }) =>
    log.actorName ?? (log.actorId ? staffNames.get(log.actorId) : null) ?? "systemu";

  const notifications: NotificationItem[] = [];
  for (const log of auditLogs) {
    if (notifications.length >= NOTIFICATIONS_LIMIT) break;
    const data =
      log.data && typeof log.data === "object" && !Array.isArray(log.data)
        ? (log.data as Record<string, unknown>)
        : {};

    if (log.entity === "SpecialistMessage") {
      notifications.push({
        id: log.id,
        kind: "message",
        title: `Wiadomość od ${actorNameOf(log)}`,
        description:
          typeof data.message === "string" ? data.message : "Nowa wiadomość od administratora.",
        createdAt: log.createdAt,
      });
      continue;
    }

    const appointment = log.entityId ? appointmentById.get(log.entityId) : null;
    if (!appointment) continue;
    const patientAndService = `${appointment.patient.name} • ${serviceName(appointment)}`;

    if (log.entity === "AppointmentApproval") {
      const approved = data.approvalStatus === "APPROVED";
      notifications.push({
        id: log.id,
        kind: approved ? "approved" : "rejected",
        title: approved ? "Wizyta została zatwierdzona" : "Wizyta została odrzucona",
        description: patientAndService,
        createdAt: log.createdAt,
        appointmentId: appointment.id,
      });
    } else if (log.action === "CREATE") {
      notifications.push({
        id: log.id,
        kind: "new",
        title: "Dodano nową wizytę",
        description: `${DATE_FORMATTER.format(appointment.startsAt)}, ${TIME_FORMATTER.format(appointment.startsAt)} • ${patientAndService}`,
        createdAt: log.createdAt,
        appointmentId: appointment.id,
      });
    } else if (data.status === "CANCELED") {
      notifications.push({
        id: log.id,
        kind: "canceled",
        title: "Wizyta została odwołana",
        description: patientAndService,
        createdAt: log.createdAt,
        appointmentId: appointment.id,
      });
    } else if (typeof data.startsAt === "string" || typeof data.endsAt === "string") {
      notifications.push({
        id: log.id,
        kind: "changed",
        title: "Zmieniono termin wizyty",
        description: `${DATE_FORMATTER.format(appointment.startsAt)}, ${TIME_FORMATTER.format(appointment.startsAt)} • ${patientAndService}`,
        createdAt: log.createdAt,
        appointmentId: appointment.id,
      });
    } else if (typeof data.note === "string" && data.note.trim()) {
      notifications.push({
        id: log.id,
        kind: "message",
        title: `Wiadomość od ${actorNameOf(log)}`,
        description: data.note.trim(),
        createdAt: log.createdAt,
        appointmentId: appointment.id,
      });
    }
  }

  if (notifications.length === 0) {
    for (const appointment of [...recentAppointments]
      .sort((left, right) => right.updatedAt.getTime() - left.updatedAt.getTime())
      .slice(0, 4)) {
      const canceled =
        appointment.status === "CANCELED" || appointment.approvalStatus === "REJECTED";
      notifications.push({
        id: `appointment-${appointment.id}`,
        kind: canceled ? "canceled" : "new",
        title: canceled ? "Wizyta została odwołana" : "Dodano wizytę do grafiku",
        description: `${DATE_FORMATTER.format(appointment.startsAt)}, ${TIME_FORMATTER.format(appointment.startsAt)} • ${appointment.patient.name}`,
        createdAt: appointment.updatedAt,
        appointmentId: appointment.id,
      });
    }
  }

  return notifications;
}

// Nieprzeczytane wiadomości czatu: jedno powiadomienie na nadawcę (z liczbą wiadomości i fragmentem ostatniej).
// Znika samo po otwarciu rozmowy; nowa wiadomość tworzy nowe powiadomienie (id zawiera id ostatniej wiadomości).
async function getChatNotifications(userId: string): Promise<NotificationItem[]> {
  const unread = await prisma.staffMessage.findMany({
    where: { recipientId: userId, readAt: null },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { id: true, senderId: true, senderOperatorName: true, createdAt: true, body: true, image: { select: { id: true } } },
  });
  if (unread.length === 0) return [];

  const bySender = new Map<string, typeof unread>();
  for (const message of unread) {
    const list = bySender.get(message.senderId) ?? [];
    list.push(message);
    bySender.set(message.senderId, list);
  }
  const senders = await prisma.user.findMany({
    where: { id: { in: [...bySender.keys()] } },
    select: { id: true, name: true },
  });
  const nameOf = new Map(senders.map((sender) => [sender.id, sender.name]));

  return [...bySender.entries()].map(([senderId, messages]) => {
    const latest = messages[0];
    const preview = latest.body.trim() ? latest.body.trim().replace(/\s+/g, " ").slice(0, 80) : latest.image ? "📷 Zdjęcie" : "";
    return {
      id: `chat-${senderId}-${latest.id}`,
      kind: "message" as const,
      title:
        messages.length > 1
          ? `${messages.length} nowe wiadomości od ${chatSenderLabel(nameOf.get(senderId) ?? "pracownika", latest.senderOperatorName)}`
          : `Nowa wiadomość od ${chatSenderLabel(nameOf.get(senderId) ?? "pracownika", latest.senderOperatorName)}`,
      description: preview,
      createdAt: latest.createdAt,
      href: `/chat?with=${senderId}`,
    };
  });
}

export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;

  let notifications: NotificationItem[];
  if (user!.role === "SPECIALIST") {
    notifications = await getSpecialistNotifications(user!.id, user!.locationId);
  } else if (user!.role === "ADMIN" || user!.role === "MANAGER" || user!.role === "RECEPTION") {
    notifications = await getAdminNotifications(
      user!.role === "ADMIN",
      user!.role === "ADMIN" ? "all" : user!.role === "MANAGER" ? user!.locationId : null,
      user!.role === "ADMIN" ? null : user!.locationId,
    );
  } else {
    return NextResponse.json({ ok: true, notifications: [], unreadCount: 0 });
  }

  // Wiadomości czatu dostaje każdy pracownik; najnowsze powiadomienia na górze.
  notifications = [...(await getChatNotifications(user!.id)), ...notifications].sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
  );

  const readRows = notifications.length
    ? await prisma.notificationRead.findMany({
        where: {
          userId: user!.id,
          notificationId: { in: notifications.map((notification) => notification.id) },
        },
        select: { notificationId: true, createdAt: true },
      })
    : [];
  const readIds = new Set(readRows.map((row) => row.notificationId));
  // Przeczytane powiadomienie zostaje na liście jeszcze przez 24 godziny od chwili
  // zaznaczenia ptaszka, potem znika (createdAt wiersza NotificationRead = moment przeczytania).
  const hideBefore = Date.now() - READ_NOTIFICATION_VISIBLE_MS;
  const expiredIds = new Set(
    readRows.filter((row) => row.createdAt.getTime() < hideBefore).map((row) => row.notificationId),
  );
  const shaped = notifications
    .filter((notification) => !expiredIds.has(notification.id))
    .map((notification) => ({
      ...notification,
      read: readIds.has(notification.id),
    }));

  return NextResponse.json({
    ok: true,
    notifications: shaped,
    unreadCount: shaped.filter((notification) => !notification.read).length,
  });
}

export async function PATCH(req: Request) {
  const { user, error } = await requireAuth();
  if (error) return error;

  const json = await req.json().catch(() => null);
  const parsed = MarkReadSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, message: "Niepoprawne dane" }, { status: 400 });
  }

  // Stan "przeczytane" to zwykłe dane użytkownika, nie zdarzenie do audytu —
  // trzymamy go w osobnej tabeli, żeby dziennik zdarzeń (AuditLog) pozostał
  // niezmienny i nigdy nie był kasowany.
  if (parsed.data.read) {
    await prisma.notificationRead.upsert({
      where: {
        userId_notificationId: { userId: user!.id, notificationId: parsed.data.notificationId },
      },
      create: { userId: user!.id, notificationId: parsed.data.notificationId },
      update: {},
    });
  } else {
    // Ponowne oznaczenie jako nieprzeczytane
    await prisma.notificationRead.deleteMany({
      where: { userId: user!.id, notificationId: parsed.data.notificationId },
    });
  }

  return NextResponse.json({ ok: true });
}
