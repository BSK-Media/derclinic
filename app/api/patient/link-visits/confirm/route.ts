import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getPatientAuth } from "@/lib/patient-auth";
import { logAudit } from "@/lib/audit";
import { RATE_LIMITS, clientIp, hitRateLimit, tooManyRequests } from "@/lib/rate-limit";
import { LINK_CODE_MAX_ATTEMPTS, linkCodeMatches, mergeGuestsIntoAccount } from "@/lib/patient-link";

const BodySchema = z.object({ code: z.string().trim().regex(/^\d{6}$/, "Kod ma 6 cyfr") });

const INVALID = "Nieprawidłowy lub wygasły kod. Poproś o nowy.";

export async function POST(req: Request) {
  const patient = await getPatientAuth();
  if (!patient) return NextResponse.json({ ok: false, message: "Zaloguj się, aby połączyć wizyty." }, { status: 401 });

  const parsed = BodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, message: parsed.error.issues[0]?.message ?? INVALID }, { status: 400 });

  const ipLimit = await hitRateLimit(RATE_LIMITS.linkVisitsConfirmIp, await clientIp());
  if (!ipLimit.allowed) return tooManyRequests(ipLimit);

  const record = await prisma.patientLinkCode.findUnique({ where: { patientId: patient.id } });
  if (!record || record.expiresAt.getTime() <= Date.now() || record.attempts >= LINK_CODE_MAX_ATTEMPTS) {
    if (record) await prisma.patientLinkCode.delete({ where: { id: record.id } }).catch(() => {});
    return NextResponse.json({ ok: false, message: INVALID }, { status: 400 });
  }

  if (!linkCodeMatches(record.id, parsed.data.code, record.codeHash)) {
    const attempts = record.attempts + 1;
    if (attempts >= LINK_CODE_MAX_ATTEMPTS) await prisma.patientLinkCode.delete({ where: { id: record.id } }).catch(() => {});
    else await prisma.patientLinkCode.update({ where: { id: record.id }, data: { attempts } });
    return NextResponse.json({ ok: false, message: INVALID }, { status: 400 });
  }

  const result = await prisma.$transaction(async (tx) => {
    // Kod jest jednorazowy: kasujemy go w tej samej transakcji (równoległe żądanie nie scali drugi raz).
    const claimed = await tx.patientLinkCode.deleteMany({ where: { id: record.id } });
    if (claimed.count === 0) return { merged: 0, movedAppointments: 0 };
    return mergeGuestsIntoAccount(tx, patient.id, record.guestPatientIds);
  });

  await logAudit({
    actor: { type: "PATIENT", id: patient.id, name: patient.name, contact: patient.phone },
    action: "MERGE",
    entity: "Patient",
    entityId: patient.id,
    summary: `Połączenie konta z wcześniejszymi kartami (kod z e-maila): scalono kart ${result.merged}, przeniesiono wizyt ${result.movedAppointments}`,
    data: { guestPatientIds: record.guestPatientIds, ...result },
  });

  return NextResponse.json({
    ok: true,
    merged: result.merged,
    movedAppointments: result.movedAppointments,
    message:
      result.merged > 0
        ? `Połączono. Przeniesione wizyty: ${result.movedAppointments}.`
        : "Nie znaleziono wcześniejszych wizyt do połączenia.",
  });
}
