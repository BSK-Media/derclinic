import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireAuth, requireStrictRole } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";

// Telefon recepcji każdej lokalizacji (pokazywany pacjentowi przy zablokowanej rezerwacji online).
// Administrator edytuje wszystkie lokalizacje, manager tylko swoją.
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = requireStrictRole(user!.role, ["ADMIN", "MANAGER"]);
  if (deny) return deny;
  const locations = await prisma.location.findMany({
    where: { isActive: true, ...(user!.role === "ADMIN" ? {} : { id: user!.locationId }) },
    orderBy: { name: "asc" },
    select: { id: true, name: true, phone: true },
  });
  return NextResponse.json({ ok: true, locations });
}

const BodySchema = z.object({
  id: z.string().min(1),
  phone: z.string().trim().max(30),
});

export async function PUT(req: Request) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = requireStrictRole(user!.role, ["ADMIN", "MANAGER"]);
  if (deny) return deny;
  const parsed = BodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, message: "Niepoprawne dane" }, { status: 400 });
  const { id } = parsed.data;
  if (user!.role !== "ADMIN" && id !== user!.locationId) {
    return NextResponse.json({ ok: false, message: "Brak dostępu do tej lokalizacji" }, { status: 403 });
  }
  const phone = parsed.data.phone.replace(/\s+/g, " ");
  const digits = phone.replace(/\D/g, "");
  if (phone && (digits.length < 9 || digits.length > 12 || !/^[+\d][\d\s-]*$/.test(phone))) {
    return NextResponse.json({ ok: false, message: "Podaj poprawny numer telefonu (min. 9 cyfr)." }, { status: 400 });
  }
  const before = await prisma.location.findUnique({ where: { id }, select: { name: true, phone: true } });
  if (!before) return NextResponse.json({ ok: false, message: "Nie znaleziono lokalizacji" }, { status: 404 });
  await prisma.location.update({ where: { id }, data: { phone: phone || null } });
  await logAudit({
    actorId: user!.id,
    action: "UPDATE",
    entity: "Location",
    entityId: id,
    summary: `Telefon recepcji — ${before.name}: ${before.phone ?? "brak"} → ${phone || "brak"}`,
    data: { from: before.phone, to: phone || null },
  });
  return NextResponse.json({ ok: true });
}
