"use client";

import * as React from "react";
import useSWR from "swr";
import { Label } from "@/components/ui/label";

export type RoomOption = { id: string; name: string; busy: boolean; suitable: boolean; open: boolean };

export function roomOptionLabel(room: RoomOption) {
  const notes = [room.busy ? "zajęty" : "", room.open ? "" : "poza godzinami", room.suitable ? "" : "bez tej usługi"].filter(Boolean);
  return notes.length ? `${room.name} — ${notes.join(", ")}` : room.name;
}

export const ROOM_SELECT_CLASS =
  "h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-base dark:border-zinc-800 dark:bg-zinc-950 md:text-sm";

/**
 * Pole „Gabinet” w formularzu nowej wizyty. value === undefined oznacza wybór systemu (z grafiku);
 * null — bez gabinetu. Gdy lokalizacja nie ma gabinetów, pole się nie pokazuje.
 */
export function RoomField({
  locationId,
  specialistId,
  serviceId,
  startsAt,
  durationMin,
  value,
  onChange,
}: {
  locationId: string;
  specialistId: string;
  serviceId?: string;
  startsAt: string;
  durationMin: number;
  value: string | null | undefined;
  onChange: (value: string | null | undefined) => void;
}) {
  const date = new Date(startsAt);
  const ready = locationId && specialistId && !Number.isNaN(date.getTime()) && durationMin > 0;
  const query = ready
    ? new URLSearchParams({
        locationId,
        specialistId,
        serviceId: serviceId ?? "",
        startsAt: date.toISOString(),
        durationMin: String(durationMin),
      }).toString()
    : null;
  const { data } = useSWR(query ? `/api/admin/appointments/room-options?${query}` : null, (url: string) => fetch(url).then((r) => r.json()));
  const options: RoomOption[] = data?.options ?? [];
  if (!options.length) return null;
  const suggested = options.find((o) => o.id === data?.suggestedId);
  const selected = value === undefined ? suggested : options.find((o) => o.id === value);
  const warning = selected && (selected.busy || !selected.open || !selected.suitable) ? roomOptionLabel(selected) : null;

  return (
    <div className="space-y-2">
      <Label>Gabinet</Label>
      <select
        className={ROOM_SELECT_CLASS}
        value={value === null ? "__none__" : (selected?.id ?? "__auto__")}
        onChange={(e) => onChange(e.target.value === "__none__" ? null : e.target.value === "__auto__" ? undefined : e.target.value)}
        aria-label="Gabinet"
      >
        {suggested ? null : <option value="__auto__">Brak wolnego pasującego gabinetu</option>}
        <option value="__none__">Bez gabinetu</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {roomOptionLabel(o)}
            {o.id === suggested?.id ? " (proponowany)" : ""}
          </option>
        ))}
      </select>
      {warning ? <div className="text-xs text-amber-700">Uwaga: {warning}</div> : null}
    </div>
  );
}
