import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getPatientAuth } from "@/lib/patient-auth";
import { logAudit } from "@/lib/audit";
import { sendTrackedEmail } from "@/lib/email-notifications";
import { linkVisitsCodeEmail } from "@/lib/email-templates";
import { RATE_LIMITS, clientIp, hitRateLimit, tooManyRequests } from "@/lib/rate-limit";
import { LINK_CODE_TTL_MS, findLinkableGuests, generateLinkCode, hashLinkCode } from "@/lib/patient-link";

// Odpowiedź jest zawsze taka sama — niezależnie od tego, czy znaleziono wcześniejszą kartę —
// żeby przycisk nie służył do sprawdzania, czyj numer lub e-mail jest w bazie.
const GENERIC_MESSAGE =
  "Jeśli znaleźliśmy wcześniejszą rezerwację, wysłaliśmy kod na adres e-mail podany przy jej umawianiu. Kod jest ważny 12 godzin.";

export async function POST() {
  const patient = await getPatientAuth();
  if (!patient) return NextResponse.json({ ok: false, message: "Zaloguj się, aby połączyć wizyty." }, { status: 401 });

  const ipLimit = await hitRateLimit(RATE_LIMITS.linkVisitsRequestIp, await clientIp());
  if (!ipLimit.allowed) return tooManyRequests(ipLimit);
  const accountLimit = await hitRateLimit(RATE_LIMITS.linkVisitsRequestAccount, patient.id);
  if (!accountLimit.allowed) return NextResponse.json({ ok: true, message: GENERIC_MESSAGE });

  const guests = await findLinkableGuests(patient);
  const withEmail = guests.filter((guest) => guest.email);

  if (withEmail.length > 0) {
    const code = generateLinkCode();
    const record = await prisma.patientLinkCode.upsert({
      where: { patientId: patient.id },
      create: { patientId: patient.id, codeHash: "pending", expiresAt: new Date(Date.now() + LINK_CODE_TTL_MS), guestPatientIds: withEmail.map((g) => g.id) },
      update: { codeHash: "pending", expiresAt: new Date(Date.now() + LINK_CODE_TTL_MS), attempts: 0, guestPatientIds: withEmail.map((g) => g.id) },
      select: { id: true },
    });
    await prisma.patientLinkCode.update({ where: { id: record.id }, data: { codeHash: hashLinkCode(record.id, code) } });

    // Jeden kod na wszystkie znalezione adresy (zwykle to ten sam adres).
    const recipients = Array.from(new Set(withEmail.map((guest) => guest.email!.toLowerCase())));
    for (const to of recipients) {
      await sendTrackedEmail({
        ...linkVisitsCodeEmail({ patientName: patient.name, code }),
        type: "PATIENT_LINK_CODE",
        to,
        patientId: patient.id,
      });
    }
  }

  await logAudit({
    actor: { type: "PATIENT", id: patient.id, name: patient.name, contact: patient.phone },
    action: "LINK_CODE_REQUEST",
    entity: "PatientAccount",
    entityId: patient.id,
    summary: withEmail.length
      ? `Prośba o połączenie wizyt z kontem — wysłano kod e-mail (znalezione wcześniejsze karty: ${withEmail.length})`
      : "Prośba o połączenie wizyt z kontem — nie znaleziono wcześniejszej karty, nic nie wysłano",
    data: { found: withEmail.length },
  });

  return NextResponse.json({ ok: true, message: GENERIC_MESSAGE });
}
