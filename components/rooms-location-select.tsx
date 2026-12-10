"use client";

import { Label } from "@/components/ui/label";

/** Wybór lokalizacji — pokazywany tylko, gdy użytkownik ma ich więcej niż jedną (admin). */
export function RoomsLocationSelect({
  locations,
  value,
  onChange,
}: {
  locations: { id: string; name: string }[];
  value: string;
  onChange: (id: string) => void;
}) {
  if (locations.length < 2) return null;
  return (
    <div className="space-y-1">
      <Label>Lokalizacja</Label>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 rounded-xl border border-zinc-200 bg-white px-3 text-base dark:border-zinc-800 dark:bg-zinc-950 md:text-sm"
      >
        {locations.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name}
          </option>
        ))}
      </select>
    </div>
  );
}
