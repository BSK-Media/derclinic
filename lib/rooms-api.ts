import { z } from "zod";
import { prisma } from "@/lib/db";
import { blocksProblem, parseOpeningHours } from "@/lib/rooms";

export const ROOM_ROLES = ["ADMIN", "MANAGER", "RECEPTION"];

type RoomUser = { role: string; locationId: string; locationScopeId: string | null };

/** Admin wybiera dowolną lokalizację; recepcja i manager działają tylko w swojej. */
export async function resolveRoomLocation(user: RoomUser, requested: string | null) {
  const locations = await prisma.location.findMany({
    where: user.role === "ADMIN" ? { isActive: true } : { id: user.locationId },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  const wanted = requested || user.locationScopeId;
  const location = locations.find((l) => l.id === wanted) ?? locations[0] ?? null;
  return { locations, location };
}

const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const RoomSchema = z.object({
  name: z.string().trim().min(1, "Podaj nazwę gabinetu").max(80),
  isActive: z.boolean(),
  openingHours: z
    .array(z.object({ weekday: z.number().int().min(0).max(6), startTime: Time, endTime: Time }))
    .min(1, "Zaznacz co najmniej jeden dzień dostępności")
    .max(7),
  serviceIds: z.array(z.string().min(1)).max(1000),
});

export function roomHoursProblem(hours: z.infer<typeof RoomSchema>["openingHours"]) {
  if (new Set(hours.map((h) => h.weekday)).size !== hours.length) return "Każdy dzień tygodnia może wystąpić tylko raz";
  return hours.map((h) => blocksProblem([h])).find(Boolean) ?? null;
}

export function shapeRoom(room: {
  id: string;
  name: string;
  isActive: boolean;
  locationId: string;
  openingHours: unknown;
  services: { serviceId: string }[];
}) {
  return {
    id: room.id,
    name: room.name,
    isActive: room.isActive,
    locationId: room.locationId,
    openingHours: parseOpeningHours(room.openingHours),
    serviceIds: room.services.map((s) => s.serviceId),
  };
}
