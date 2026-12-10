"use client";

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/confirm-provider";
import { roomOptionLabel, type RoomOption } from "@/components/room-select";
import { sendBooking } from "@/lib/booking-request";

// Zmiana gabinetu istniejącej wizyty. Ręczny wybór nie jest potem nadpisywany zmianami grafiku.
export function AppointmentRoomSelect({
  appointmentId,
  currentId,
  currentName,
  options,
  onChanged,
}: {
  appointmentId: string;
  currentId: string | null;
  currentName: string | null;
  options: RoomOption[];
  onChanged: () => void;
}) {
  const confirm = useConfirm();
  const [open, setOpen] = React.useState(false);
  const [selected, setSelected] = React.useState(currentId ?? "");
  const [saving, setSaving] = React.useState(false);

  if (!options.length && !currentName) return null;

  async function save() {
    setSaving(true);
    try {
      const { res, out, cancelled } = await sendBooking(confirm, `/api/admin/appointments/${appointmentId}`, "PATCH", {
        roomId: selected || null,
      });
      if (cancelled) return;
      if (!res.ok || !out?.ok) return toast.error(out?.message || "Nie udało się zmienić gabinetu");
      toast.success("Zmieniono gabinet");
      setOpen(false);
      onChanged();
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <div>
        Gabinet: <strong>{currentName ?? "brak"}</strong>{" "}
        <button
          type="button"
          onClick={() => {
            setSelected(currentId ?? "");
            setOpen(true);
          }}
          className="ml-1 rounded-lg border px-2 py-0.5 text-xs font-medium text-indigo-700 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-500/10"
        >
          Zmień
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span>Gabinet:</span>
      <select
        value={selected}
        onChange={(e) => setSelected(e.target.value)}
        className="h-9 rounded-xl border border-zinc-200 bg-white px-2 text-base dark:border-zinc-800 dark:bg-zinc-950 md:text-sm"
        aria-label="Gabinet"
      >
        <option value="">Bez gabinetu</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {roomOptionLabel(o)}
          </option>
        ))}
      </select>
      <Button size="sm" onClick={save} disabled={saving || selected === (currentId ?? "")}>
        {saving ? "Zapisywanie…" : "Zapisz"}
      </Button>
      <Button size="sm" variant="outline" onClick={() => setOpen(false)} disabled={saving}>
        Anuluj
      </Button>
    </div>
  );
}
