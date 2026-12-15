import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireAuth, requireStrictRole } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { getBookingBlockSettings } from "@/lib/booking-block";
import { BOOKING_BLOCK_SETTINGS_ID, DEFAULT_BOOKING_BLOCK_SETTINGS } from "@/lib/booking-block-rules";

export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = requireStrictRole(user!.role, ["ADMIN", "MANAGER"]);
  if (deny) return deny;
  return NextResponse.json({ ok: true, settings: await getBookingBlockSettings(), defaults: DEFAULT_BOOKING_BLOCK_SETTINGS });
}

const limit = z.coerce.number().int().min(0).max(50);
const months = z.coerce.number().int().min(1).max(60);
const BodySchema = z.object({
  enabled: z.boolean(),
  newCancel: limit,
  newResched: limit,
  newNoShow: limit,
  retCancel: limit,
  retResched: limit,
  retNoShow: limit,
  windowMonthsNew: months,
  windowMonthsReturning: months,
  cancelCountMode: z.enum(["ALL", "LATE"]),
  lateHours: z.coerce.number().int().min(1).max(720),
});

export async function PUT(req: Request) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = requireStrictRole(user!.role, ["ADMIN", "MANAGER"]);
  if (deny) return deny;
  const parsed = BodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: "Limity: liczby od 0 (wyłączony) do 50, okres 1–60 miesięcy, godziny 1–720." },
      { status: 400 },
    );
  }
  const before = await getBookingBlockSettings();
  await prisma.bookingBlockSettings.upsert({
    where: { id: BOOKING_BLOCK_SETTINGS_ID },
    create: { id: BOOKING_BLOCK_SETTINGS_ID, ...parsed.data },
    update: parsed.data,
  });
  await logAudit({
    actorId: user!.id,
    action: "UPDATE",
    entity: "BookingBlockSettings",
    entityId: BOOKING_BLOCK_SETTINGS_ID,
    summary: "Zmiana ustawień blokady rezerwacji online",
    data: { before, after: parsed.data },
  });
  return NextResponse.json({ ok: true, settings: parsed.data });
}
