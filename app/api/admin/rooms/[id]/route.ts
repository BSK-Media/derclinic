import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAuth, requireStrictRole } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { ROOM_ROLES, roomHoursProblem, RoomSchema, shapeRoom } from "@/lib/rooms-api";

function bad(message: string, status = 400) {
  return NextResponse.json({ ok: false, message }, { status });
}

async function findRoom(id: string, user: { role: string; locationId: string }) {
  return prisma.room.findFirst({
    where: { id, ...(user.role === "ADMIN" ? {} : { locationId: user.locationId }) },
    select: { id: true, name: true, locationId: true },
  });
}

export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = requireStrictRole(user!.role, ROOM_ROLES);
  if (deny) return deny;
  const existing = await findRoom(id, user!);
  if (!existing) return bad("Nie znaleziono gabinetu", 404);

  const parsed = RoomSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad(parsed.error.issues[0]?.message || "Niepoprawne dane");
  const problem = roomHoursProblem(parsed.data.openingHours);
  if (problem) return bad(problem);

  const { name, isActive, openingHours, serviceIds } = parsed.data;
  const duplicate = await prisma.room.findFirst({
    where: { id: { not: id }, locationId: existing.locationId, name: { equals: name, mode: "insensitive" } },
    select: { id: true },
  });
  if (duplicate) return bad("W tej lokalizacji jest już gabinet o takiej nazwie");

  const room = await prisma.room.update({
    where: { id },
    data: {
      name,
      isActive,
      openingHours,
      services: { deleteMany: {}, create: [...new Set(serviceIds)].map((serviceId) => ({ serviceId })) },
    },
    include: { services: true },
  });
  await logAudit({
    actorId: user!.id,
    action: "UPDATE",
    entity: "Room",
    entityId: id,
    summary: `Zmiana gabinetu: ${name}`,
    data: parsed.data,
  });

  return NextResponse.json({ ok: true, room: shapeRoom(room) });
}

export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = requireStrictRole(user!.role, ROOM_ROLES);
  if (deny) return deny;
  const existing = await findRoom(id, user!);
  if (!existing) return bad("Nie znaleziono gabinetu", 404);

  if (await prisma.appointment.count({ where: { roomId: id } })) {
    return bad("Ten gabinet ma już wizyty — można go tylko wyłączyć.");
  }
  await prisma.room.delete({ where: { id } });
  await logAudit({ actorId: user!.id, action: "DELETE", entity: "Room", entityId: id, summary: `Usunięcie gabinetu: ${existing.name}` });

  return NextResponse.json({ ok: true });
}
