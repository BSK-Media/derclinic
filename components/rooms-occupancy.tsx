"use client";

import * as React from "react";
import Link from "next/link";
import useSWR from "swr";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RoomsLocationSelect } from "@/components/rooms-location-select";
import { warsawDateKey } from "@/lib/warsaw-time";
import { minutesToTime, timeToMinutes } from "@/lib/public-booking";

const fetcher = (url: string) => fetch(url).then((r) => r.json());
const HOUR_HEIGHT = 72;

type Room = {
  id: string;
  name: string;
  isActive: boolean;
  openingHours: { weekday: number; startTime: string; endTime: string }[];
};
type Visit = {
  id: string;
  roomId: string;
  startMinutes: number;
  endMinutes: number;
  patient: string | null;
  service: string;
  specialist: string;
};
type Problem = { id: string; startsAt: string; patient: string; specialist: string; problem: string };

function shiftDate(key: string, days: number) {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Wizyty nakładające się w jednym gabinecie (umówione mimo ostrzeżenia) stają obok siebie.
function lanes(visits: Visit[]) {
  const ends: number[] = [];
  const placed = visits.map((visit) => {
    let lane = ends.findIndex((end) => end <= visit.startMinutes);
    if (lane === -1) lane = ends.length;
    ends[lane] = visit.endMinutes;
    return { visit, lane };
  });
  return { placed, count: Math.max(1, ends.length) };
}

export function RoomsOccupancy({ locationId, onLocationChange }: { locationId: string; onLocationChange: (id: string) => void }) {
  const [date, setDate] = React.useState(() => warsawDateKey());
  const { data, isLoading } = useSWR(`/api/admin/rooms/occupancy?locationId=${locationId}&date=${date}`, fetcher, {
    refreshInterval: 30000,
  });
  const visits: Visit[] = data?.visits ?? [];
  const problems: Problem[] = data?.problems ?? [];
  const rooms: Room[] = (data?.rooms ?? []).filter((r: Room) => r.isActive || visits.some((v) => v.roomId === r.id));
  const weekday: number = data?.weekday ?? 0;

  const openRanges = rooms.map((room) => room.openingHours.find((h) => h.weekday === weekday));
  const starts = [...openRanges.flatMap((h) => (h ? [timeToMinutes(h.startTime)] : [])), ...visits.map((v) => v.startMinutes)];
  const ends = [...openRanges.flatMap((h) => (h ? [timeToMinutes(h.endTime)] : [])), ...visits.map((v) => v.endMinutes)];
  const firstHour = starts.length ? Math.floor(Math.min(...starts) / 60) : 8;
  const lastHour = ends.length ? Math.ceil(Math.max(...ends) / 60) : 18;
  const hours = Array.from({ length: lastHour - firstHour }, (_, i) => firstHour + i);
  const y = (minutes: number) => ((minutes - firstHour * 60) / 60) * HOUR_HEIGHT;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <RoomsLocationSelect locations={data?.locations ?? []} value={data?.locationId ?? ""} onChange={onLocationChange} />
        <div className="flex flex-col gap-1">
          <Label>Dzień</Label>
          <Input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="w-44" />
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setDate((d) => shiftDate(d, -1))} aria-label="Poprzedni dzień">
            ‹
          </Button>
          <Button variant="outline" onClick={() => setDate(warsawDateKey())}>
            Dzisiaj
          </Button>
          <Button variant="outline" onClick={() => setDate((d) => shiftDate(d, 1))} aria-label="Następny dzień">
            ›
          </Button>
        </div>
      </div>

      {problems.length ? (
        <Card className="space-y-2 border-amber-300 p-4 dark:border-amber-500/40">
          <div className="text-sm font-medium">Przyszłe wizyty do poprawy ({problems.length})</div>
          <div className="max-h-48 space-y-1 overflow-y-auto text-sm">
            {problems.map((p) => (
              <Link key={p.id} href={`/admin/appointments/${p.id}`} className="block hover:underline">
                {new Date(p.startsAt).toLocaleString("pl-PL", { dateStyle: "short", timeStyle: "short" })} · {p.patient} · {p.specialist} —{" "}
                <span className="text-amber-700 dark:text-amber-300">{p.problem}</span>
              </Link>
            ))}
          </div>
        </Card>
      ) : null}

      {isLoading ? <div className="text-sm text-zinc-500">Ładowanie…</div> : null}
      {!isLoading && rooms.length === 0 ? (
        <Card className="p-6 text-sm text-zinc-500">Najpierw dodaj gabinety na „Liście gabinetów”.</Card>
      ) : null}

      {rooms.length ? (
        <Card className="overflow-x-auto p-0">
          <div className="flex min-w-max">
            <div className="sticky left-0 z-10 w-14 shrink-0 border-r bg-white dark:border-white/10 dark:bg-zinc-950">
              <div className="h-10 border-b dark:border-white/10" />
              {hours.map((h) => (
                <div key={h} style={{ height: HOUR_HEIGHT }} className="border-b px-1 text-right text-xs text-zinc-500 dark:border-white/10">
                  {minutesToTime(h * 60)}
                </div>
              ))}
            </div>
            {rooms.map((room, index) => {
              const open = openRanges[index];
              const { placed, count } = lanes(visits.filter((v) => v.roomId === room.id));
              return (
                <div key={room.id} className="min-w-44 flex-1 border-r dark:border-white/10">
                  <div className="flex h-10 items-center justify-center border-b px-2 text-sm font-medium dark:border-white/10">
                    {room.name}
                  </div>
                  <div className="relative bg-zinc-100 dark:bg-white/[0.03]" style={{ height: hours.length * HOUR_HEIGHT }}>
                    {/* Białe pole = gabinet dostępny i wolny; szare = poza godzinami gabinetu. */}
                    {open ? (
                      <div
                        className="absolute inset-x-0 bg-white dark:bg-emerald-500/5"
                        style={{ top: y(timeToMinutes(open.startTime)), height: y(timeToMinutes(open.endTime)) - y(timeToMinutes(open.startTime)) }}
                      />
                    ) : null}
                    {hours.map((h) => (
                      <div key={h} className="absolute inset-x-0 border-b border-zinc-100 dark:border-white/5" style={{ top: y(h * 60), height: HOUR_HEIGHT }} />
                    ))}
                    {placed.map(({ visit, lane }) => (
                      <Link
                        key={visit.id}
                        href={`/admin/appointments/${visit.id}`}
                        className="absolute overflow-hidden rounded-lg border border-emerald-300 bg-emerald-100 p-1 text-[11px] leading-tight text-emerald-950 dark:border-emerald-500/40 dark:bg-emerald-500/20 dark:text-emerald-100"
                        style={{
                          top: y(visit.startMinutes),
                          height: Math.max(22, y(visit.endMinutes) - y(visit.startMinutes) - 2),
                          left: `calc(${(lane / count) * 100}% + 2px)`,
                          width: `calc(${100 / count}% - 4px)`,
                        }}
                        title={[`${minutesToTime(visit.startMinutes)}–${minutesToTime(visit.endMinutes)}`, visit.specialist, visit.patient, visit.service]
                          .filter(Boolean)
                          .join(" · ")}
                      >
                        <div className="font-semibold">
                          {minutesToTime(visit.startMinutes)}–{minutesToTime(visit.endMinutes)} {visit.specialist}
                        </div>
                        <div>{[visit.patient, visit.service].filter(Boolean).join(" · ")}</div>
                      </Link>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}
    </div>
  );
}
