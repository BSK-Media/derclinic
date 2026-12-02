import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireAuth, requireStrictRole, scopedLocationWhere } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { recordPercentChange } from "@/lib/percent-history";

export const dynamic = "force-dynamic";

const BodySchema = z.object({ payoutPercent: z.number().int().min(0).max(100) });

// Ogólny procent specjalisty (wynagrodzenie): administrator, manager i recepcja. Osobny endpoint, żeby recepcja
// nie potrzebowała dostępu do zarządzania kontami (hasła, role, dane pracowników).
export async function PUT(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = requireStrictRole(user!.role, ["ADMIN", "MANAGER", "RECEPTION"]);
  if (deny) return deny;

  const parsed = BodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, message: "Podaj procent jako liczbę całkowitą od 0 do 100" }, { status: 400 });
  }
  const { payoutPercent } = parsed.data;

  const specialist = await prisma.user.findFirst({
    where: { id: params.id, role: "SPECIALIST", ...scopedLocationWhere(user!) },
    select: { id: true, name: true, payoutPercent: true },
  });
  if (!specialist) return NextResponse.json({ ok: false, message: "Nie znaleziono specjalisty" }, { status: 404 });
  if (specialist.payoutPercent === payoutPercent) return NextResponse.json({ ok: true, unchanged: true });

  await prisma.user.update({ where: { id: specialist.id }, data: { payoutPercent } });
  // Zmiana działa od teraz — poprzednie okresy zostają rozliczone starym procentem (historia procentów).
  await recordPercentChange({ specialistId: specialist.id, percent: payoutPercent, changedById: user!.id });
  await logAudit({
    actorId: user!.id,
    action: "UPDATE",
    entity: "Specialist",
    entityId: specialist.id,
    summary: `Procent specjalisty ${specialist.name}: ${specialist.payoutPercent}% → ${payoutPercent}%`,
    data: { changes: { payoutPercent: { from: specialist.payoutPercent, to: payoutPercent } } },
  });

  return NextResponse.json({ ok: true, payoutPercent });
}
