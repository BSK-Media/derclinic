import { NextResponse } from "next/server";
import { requireAuth, requireStrictRole } from "@/lib/api-helpers";
import { prisma } from "@/lib/db";
import { roomOptions } from "@/lib/rooms-server";

// Gabinety do wyboru w formularzu nowej wizyty, z podpowiedzią z grafiku.
export async function GET(req: Request) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = requireStrictRole(user!.role, ["ADMIN", "MANAGER", "RECEPTION"]);
  if (deny) return deny;

  const url = new URL(req.url);
  const locationId = user!.role === "ADMIN" ? (url.searchParams.get("locationId") ?? "") : user!.locationId;
  const specialistId = url.searchParams.get("specialistId") ?? "";
  const startsAt = new Date(url.searchParams.get("startsAt") ?? "");
  const durationMin = Number(url.searchParams.get("durationMin") ?? 30);
  if (!locationId || !specialistId || Number.isNaN(startsAt.getTime()) || !(durationMin > 0)) {
    return NextResponse.json({ ok: true, options: [], suggestedId: null });
  }

  const result = await roomOptions(prisma, {
    locationId,
    specialistId,
    serviceId: url.searchParams.get("serviceId") || null,
    startsAt,
    endsAt: new Date(startsAt.getTime() + durationMin * 60000),
  });
  return NextResponse.json({ ok: true, ...result });
}
