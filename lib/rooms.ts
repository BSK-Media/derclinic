// Gabinety — czysta logika (bez bazy), wspólna dla serwera i przeglądarki.
// Gabinet jest zajęty wyłącznie w czasie wizyt i rezerwacji czasu; wpis w grafiku tylko go podpowiada.

import { timeToMinutes } from "@/lib/public-booking";

export type OpeningHours = { weekday: number; startTime: string; endTime: string };

export type RoomInfo = {
  id: string;
  name: string;
  isActive: boolean;
  openingHours: OpeningHours[];
  serviceIds: string[];
};

/** Zajęcie gabinetu w minutach jednego (warszawskiego) dnia. */
export type RoomBusy = { roomId: string; startMinutes: number; endMinutes: number };

export function parseOpeningHours(value: unknown): OpeningHours[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (h): h is OpeningHours =>
      Boolean(h) && typeof h.weekday === "number" && typeof h.startTime === "string" && typeof h.endTime === "string",
  );
}

/** Usługa przypisana do jakiegoś gabinetu idzie tylko do przypisanych; nieprzypisana do żadnego — do każdego. */
export function roomSupportsService(room: RoomInfo, serviceId: string | null, rooms: RoomInfo[]) {
  if (!serviceId) return true;
  const restricted = rooms.some((r) => r.isActive && r.serviceIds.includes(serviceId));
  return !restricted || room.serviceIds.includes(serviceId);
}

export function roomOpenAt(room: RoomInfo, weekday: number, startMinutes: number, endMinutes: number) {
  return room.openingHours.some(
    (h) => h.weekday === weekday && startMinutes >= timeToMinutes(h.startTime) && endMinutes <= timeToMinutes(h.endTime),
  );
}

export function roomBusyAt(roomId: string, busy: RoomBusy[], startMinutes: number, endMinutes: number) {
  return busy.some((b) => b.roomId === roomId && startMinutes < b.endMinutes && endMinutes > b.startMinutes);
}

export type RoomSlot = {
  rooms: RoomInfo[];
  busy: RoomBusy[];
  serviceId: string | null;
  weekday: number;
  startMinutes: number;
  endMinutes: number;
};

/** Pierwszy wolny, otwarty i pasujący gabinet (preferowany ma pierwszeństwo); null, gdy żadnego nie ma. */
export function pickFreeRoom({ rooms, busy, serviceId, weekday, startMinutes, endMinutes, preferredRoomId }: RoomSlot & { preferredRoomId?: string | null }) {
  const fits = (room: RoomInfo) =>
    room.isActive &&
    roomSupportsService(room, serviceId, rooms) &&
    roomOpenAt(room, weekday, startMinutes, endMinutes) &&
    !roomBusyAt(room.id, busy, startMinutes, endMinutes);
  const preferred = rooms.find((r) => r.id === preferredRoomId);
  if (preferred && fits(preferred)) return preferred.id;
  return rooms.find(fits)?.id ?? null;
}

/** Gabinet z bloku grafiku obejmującego początek wizyty. */
export function blockRoomAt(blocks: { startTime: string; endTime: string; roomId?: string | null }[], startMinutes: number) {
  const block = blocks.find((b) => startMinutes >= timeToMinutes(b.startTime) && startMinutes < timeToMinutes(b.endTime));
  return block?.roomId ?? null;
}

/** Czy bloki jednego dnia są poprawne (koniec po początku, bez nakładania); zwraca komunikat błędu. */
export function blocksProblem(blocks: { startTime: string; endTime: string }[]) {
  const sorted = [...blocks].sort((a, b) => a.startTime.localeCompare(b.startTime));
  for (let i = 0; i < sorted.length; i += 1) {
    if (sorted[i].endTime <= sorted[i].startTime) return "godzina zakończenia musi być późniejsza niż rozpoczęcia";
    if (i > 0 && sorted[i].startTime < sorted[i - 1].endTime) return "bloki godzin nie mogą się nakładać";
  }
  return null;
}
