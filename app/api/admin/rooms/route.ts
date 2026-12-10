import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAuth, requireStrictRole } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { RESERVATION_SERVICE_NAME } from "@/lib/online-booking";
import { resolveRoomLocation, ROOM_ROLES, roomHoursProblem, RoomSchema, shapeRoom } from "@/lib/rooms-api";

function bad(message: string, status = 400) {
  return NextResponse.json({ ok: false, message }, { status });
}

export async function GET(req: Request) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = requireStrictRole(user!.role, ROOM_ROLES);
  if (deny) return deny;

  const { locations, location } = await resolveRoomLocation(user!, new URL(req.url).searchParams.get("locationId"));
  const [rooms, services] = await Promise.all([
    location
      ? prisma.room.findMany({ where: { locationId: location.id }, orderBy: { name: "asc" }, include: { services: true } })
      : Promise.resolve([]),
    prisma.service.findMany({
      where: { isArchived: false, name: { not: RESERVATION_SERVICE_NAME } },
      orderBy: [{ category: "asc" }, { name: "asc" }],
      select: { id: true, name: true, category: true },
    }),
  ]);

  return NextResponse.json({ ok: true, locations, locationId: location?.id ?? null, rooms: rooms.map(shapeRoom), services });
}

export async function POST(req: Request) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = requireStrictRole(user!.role, ROOM_ROLES);
  if (deny) return deny;

  const json = await req.json().catch(() => null);
  const parsed = RoomSchema.safeParse(json);
  if (!parsed.success) return bad(parsed.error.issues[0]?.message || "Niepoprawne dane");
  const problem = roomHoursProblem(parsed.data.openingHours);
  if (problem) return bad(problem);

  const requested = typeof json.locationId === "string" ? json.locationId : null;
  const { location } = await resolveRoomLocation(user!, requested);
  if (!location || (requested && requested !== location.id)) return bad("Nie możesz dodać gabinetu w tej lokalizacji", 403);

  const { name, isActive, openingHours, serviceIds } = parsed.data;
  const duplicate = await prisma.room.findFirst({
    where: { locationId: location.id, name: { equals: name, mode: "insensitive" } },
    select: { id: true },
  });
  if (duplicate) return bad("W tej lokalizacji jest już gabinet o takiej nazwie");

  const room = await prisma.room.create({
    data: {
      locationId: location.id,
      name,
      isActive,
      openingHours,
      services: { create: [...new Set(serviceIds)].map((serviceId) => ({ serviceId })) },
    },
    include: { services: true },
  });
  await logAudit({
    actorId: user!.id,
    action: "CREATE",
    entity: "Room",
    entityId: room.id,
    summary: `Nowy gabinet: ${name} (${location.name})`,
    data: parsed.data,
  });

  return NextResponse.json({ ok: true, room: shapeRoom(room) });
}
