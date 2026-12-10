"use client";

import * as React from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useConfirm } from "@/components/confirm-provider";
import { RoomsLocationSelect } from "@/components/rooms-location-select";

const fetcher = (url: string) => fetch(url).then((r) => r.json());
const WEEKDAYS = ["Poniedziałek", "Wtorek", "Środa", "Czwartek", "Piątek", "Sobota", "Niedziela"];
const SHORT = ["pon", "wt", "śr", "czw", "pt", "sob", "ndz"];

type Room = {
  id: string;
  name: string;
  isActive: boolean;
  locationId: string;
  openingHours: { weekday: number; startTime: string; endTime: string }[];
  serviceIds: string[];
};
type Service = { id: string; name: string; category: string | null };
type HoursRow = { enabled: boolean; startTime: string; endTime: string };

function hoursSummary(room: Room) {
  return [...room.openingHours]
    .sort((a, b) => a.weekday - b.weekday)
    .map((h) => `${SHORT[h.weekday]} ${h.startTime}–${h.endTime}`)
    .join(", ");
}

export function RoomsList({ locationId, onLocationChange }: { locationId: string; onLocationChange: (id: string) => void }) {
  const confirm = useConfirm();
  const { data, mutate, isLoading } = useSWR(`/api/admin/rooms?locationId=${locationId}`, fetcher);
  const rooms: Room[] = data?.rooms ?? [];
  const services: Service[] = data?.services ?? [];
  const activeLocationId: string = data?.locationId ?? "";

  const [editing, setEditing] = React.useState<Room | "new" | null>(null);
  const [name, setName] = React.useState("");
  const [isActive, setIsActive] = React.useState(true);
  const [hours, setHours] = React.useState<HoursRow[]>([]);
  const [serviceIds, setServiceIds] = React.useState<string[]>([]);
  const [search, setSearch] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  function open(room: Room | "new") {
    setEditing(room);
    setName(room === "new" ? "" : room.name);
    setIsActive(room === "new" ? true : room.isActive);
    setServiceIds(room === "new" ? [] : room.serviceIds);
    setSearch("");
    setHours(
      WEEKDAYS.map((_, weekday) => {
        if (room === "new") return { enabled: weekday < 5, startTime: "08:00", endTime: "20:00" };
        const found = room.openingHours.find((h) => h.weekday === weekday);
        return found
          ? { enabled: true, startTime: found.startTime, endTime: found.endTime }
          : { enabled: false, startTime: "08:00", endTime: "20:00" };
      }),
    );
  }

  function updateHours(weekday: number, patch: Partial<HoursRow>) {
    setHours((prev) => prev.map((row, i) => (i === weekday ? { ...row, ...patch } : row)));
  }

  async function save() {
    if (!editing) return;
    setSaving(true);
    try {
      const res = await fetch(editing === "new" ? "/api/admin/rooms" : `/api/admin/rooms/${editing.id}`, {
        method: editing === "new" ? "POST" : "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          locationId: activeLocationId,
          name,
          isActive,
          serviceIds,
          openingHours: hours.flatMap((row, weekday) =>
            row.enabled ? [{ weekday, startTime: row.startTime, endTime: row.endTime }] : [],
          ),
        }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out?.ok) return toast.error(out?.message || "Nie udało się zapisać gabinetu");
      toast.success("Zapisano gabinet");
      setEditing(null);
      mutate();
    } finally {
      setSaving(false);
    }
  }

  async function remove(room: Room) {
    const ok = await confirm({
      title: "Usunąć gabinet?",
      message: `„${room.name}” zniknie z listy i z grafików. Gabinetu z wizytami nie da się usunąć.`,
      confirmLabel: "Usuń",
    });
    if (!ok) return;
    const res = await fetch(`/api/admin/rooms/${room.id}`, { method: "DELETE" });
    const out = await res.json().catch(() => ({}));
    if (!res.ok || !out?.ok) return toast.error(out?.message || "Nie udało się usunąć gabinetu");
    toast.success("Usunięto gabinet");
    mutate();
  }

  const shownServices = services.filter((s) =>
    `${s.category ?? ""} ${s.name}`.toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <RoomsLocationSelect locations={data?.locations ?? []} value={activeLocationId} onChange={onLocationChange} />
        <Button onClick={() => open("new")} disabled={!activeLocationId}>
          Dodaj gabinet
        </Button>
      </div>

      {isLoading ? <div className="text-sm text-zinc-500">Ładowanie…</div> : null}
      {!isLoading && rooms.length === 0 ? (
        <Card className="p-6 text-sm text-zinc-500">Nie ma jeszcze gabinetów w tej lokalizacji.</Card>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2">
        {rooms.map((room) => (
          <Card key={room.id} className="space-y-2 p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="font-medium">{room.name}</div>
              {room.isActive ? null : (
                <span className="rounded-full bg-zinc-200 px-2 py-0.5 text-xs dark:bg-white/10">Wyłączony</span>
              )}
            </div>
            <div className="text-xs text-zinc-500">{hoursSummary(room)}</div>
            <div className="text-xs text-zinc-500">
              {room.serviceIds.length
                ? `Usługi: ${services.filter((s) => room.serviceIds.includes(s.id)).map((s) => s.name).join(", ")}`
                : "Brak przypisanych usług — tylko usługi nieprzypisane do żadnego gabinetu."}
            </div>
            <div className="flex gap-2 pt-1">
              <Button size="sm" variant="outline" onClick={() => open(room)}>
                Edytuj
              </Button>
              <Button size="sm" variant="outline" onClick={() => remove(room)}>
                Usuń
              </Button>
            </div>
          </Card>
        ))}
      </div>

      <Dialog open={Boolean(editing)} onOpenChange={(o) => (!o && !saving ? setEditing(null) : null)}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing === "new" ? "Nowy gabinet" : "Edycja gabinetu"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1">
              <Label>Nazwa</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="np. Gabinet 1" />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
              Gabinet włączony
            </label>

            <div className="space-y-2">
              <Label>Godziny dostępności</Label>
              {hours.map((row, weekday) => (
                <div key={weekday} className="flex flex-wrap items-center gap-2 text-sm">
                  <label className="flex w-36 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={row.enabled}
                      onChange={(e) => updateHours(weekday, { enabled: e.target.checked })}
                    />
                    {WEEKDAYS[weekday]}
                  </label>
                  {row.enabled ? (
                    <div className="flex items-center gap-2">
                      <Input type="time" value={row.startTime} onChange={(e) => updateHours(weekday, { startTime: e.target.value })} className="h-9 w-28" />
                      <span className="text-zinc-400">–</span>
                      <Input type="time" value={row.endTime} onChange={(e) => updateHours(weekday, { endTime: e.target.value })} className="h-9 w-28" />
                    </div>
                  ) : (
                    <span className="text-zinc-400">Niedostępny</span>
                  )}
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <Label>Usługi wykonywane w gabinecie ({serviceIds.length})</Label>
              <div className="text-xs text-zinc-500">
                Usługę, której nie przypiszesz do żadnego gabinetu, można wykonać w każdym.
              </div>
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Szukaj usługi" />
              <div className="max-h-56 space-y-1 overflow-y-auto rounded-xl border p-2 dark:border-white/10">
                {shownServices.map((s) => (
                  <label key={s.id} className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={serviceIds.includes(s.id)}
                      onChange={(e) =>
                        setServiceIds((prev) => (e.target.checked ? [...prev, s.id] : prev.filter((id) => id !== s.id)))
                      }
                    />
                    <span>
                      {s.category ? <span className="text-zinc-500">{s.category} — </span> : null}
                      {s.name}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)} disabled={saving}>
              Anuluj
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving ? "Zapisywanie…" : "Zapisz"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
