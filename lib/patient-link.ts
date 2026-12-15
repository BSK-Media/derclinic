import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

// Łączenie konta pacjenta z wcześniejszymi kartami gościa (rezerwacje sprzed założenia konta).
// Dowodem tożsamości jest 6-cyfrowy kod wysłany na adres e-mail zapisany na starej karcie.

export const LINK_CODE_TTL_MS = 12 * 60 * 60 * 1000; // 12 godzin
export const LINK_CODE_MAX_ATTEMPTS = 5;

export function generateLinkCode() {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export function hashLinkCode(id: string, code: string) {
  return createHash("sha256").update(`${id}:${code}`).digest("hex");
}

export function linkCodeMatches(id: string, code: string, expectedHash: string) {
  const a = Buffer.from(hashLinkCode(id, code), "hex");
  const b = Buffer.from(expectedHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Karty gościa (bez hasła i bez Google/Facebooka) z tym samym telefonem lub e-mailem co konto. */
export async function findLinkableGuests(account: { id: string; phone: string | null; email: string | null }) {
  const or: Prisma.PatientWhereInput[] = [];
  if (account.phone) or.push({ phone: account.phone });
  if (account.email) or.push({ email: { equals: account.email, mode: "insensitive" } });
  if (or.length === 0) return [];
  return prisma.patient.findMany({
    where: {
      id: { not: account.id },
      passwordHash: null,
      googleSub: null,
      facebookId: null,
      accountDeletedAt: null,
      OR: or,
    },
    select: { id: true, name: true, phone: true, email: true },
  });
}

/**
 * Przenosi całą historię kart gościa na kartę konta i usuwa karty gościa. Wizyty zachowują
 * swoją lokalizację. Przy konfliktach (zgody, listy newslettera) wygrywa to, co ma konto.
 */
export async function mergeGuestsIntoAccount(tx: Prisma.TransactionClient, accountId: string, guestIds: string[]) {
  const guests = await tx.patient.findMany({
    where: { id: { in: guestIds }, passwordHash: null, googleSub: null, facebookId: null },
    select: { id: true, loyaltyPoints: true },
  });
  const ids = guests.map((guest) => guest.id);
  if (ids.length === 0) return { merged: 0, movedAppointments: 0 };

  const inIds = { patientId: { in: ids } };
  const toAccount = { patientId: accountId };
  const movedAppointments = await tx.appointment.updateMany({ where: inIds, data: toAccount });
  await tx.retailSale.updateMany({ where: inIds, data: toAccount });
  await tx.voucher.updateMany({ where: inIds, data: toAccount });
  await tx.patientPackage.updateMany({ where: inIds, data: toAccount });
  await tx.patientPackage.updateMany({ where: { holderPatientId: { in: ids } }, data: { holderPatientId: accountId } });
  await tx.loyaltyPointsTransaction.updateMany({ where: inIds, data: toAccount });
  await tx.patientDataChangeRequest.updateMany({ where: inIds, data: toAccount });
  await tx.imageConsentRevocationRequest.updateMany({ where: inIds, data: toAccount });
  await tx.imageConsentChange.updateMany({ where: inIds, data: toAccount });
  await tx.patientConsentEvent.updateMany({ where: inIds, data: toAccount });
  await tx.patientConsentDocument.updateMany({ where: inIds, data: toAccount });
  await tx.pushSubscription.updateMany({ where: inIds, data: toAccount });

  // Zgody: jedna na rodzaj — przenosimy tylko te, których konto jeszcze nie ma.
  const haveTypes = (await tx.patientConsent.findMany({ where: toAccount, select: { type: true } })).map((c) => c.type);
  const guestConsents = await tx.patientConsent.findMany({ where: inIds, orderBy: { id: "asc" } });
  const seen = new Set<string>(haveTypes);
  for (const consent of guestConsents) {
    if (seen.has(consent.type)) continue;
    seen.add(consent.type);
    await tx.patientConsent.update({ where: { id: consent.id }, data: toAccount });
  }

  // Listy newslettera: klucz złożony (lista, pacjent) — pomijamy listy, na których konto już jest.
  const accountLists = (await tx.newsletterListMember.findMany({ where: toAccount, select: { listId: true } })).map((m) => m.listId);
  const members = await tx.newsletterListMember.findMany({ where: inIds });
  const takenLists = new Set<string>(accountLists);
  for (const member of members) {
    if (takenLists.has(member.listId)) continue;
    takenLists.add(member.listId);
    await tx.newsletterListMember.update({
      where: { listId_patientId: { listId: member.listId, patientId: member.patientId } },
      data: toAccount,
    });
  }

  const points = guests.reduce((sum, guest) => sum + guest.loyaltyPoints, 0);
  if (points !== 0) await tx.patient.update({ where: { id: accountId }, data: { loyaltyPoints: { increment: points } } });

  await tx.patient.deleteMany({ where: { id: { in: ids } } });
  return { merged: ids.length, movedAppointments: movedAppointments.count };
}
