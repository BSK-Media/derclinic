"use client";

import * as React from "react";
import Link from "next/link";
import useSWR from "swr";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { RoomsLocationSelect } from "@/components/rooms-location-select";
import { warsawDateKey } from "@/lib/warsaw-time";
import { minutesToTime, timeToMinutes } from "@/lib/public-booking";

const fetcher = (url: string) => fetch(url).then((r) => r.json());
const ROW_MINUTES = 30;

type Room = {
  id: string;
  name: string;
  isActive: boolean;
  openingHours: { weekday: number; startTime: string; endTime: string }[];
};
type Range = { startMinutes: number; endMinutes: number };
type Visit = Range & { id: string; roomId: string; patient: string | null; service: string; specialist: string };
type Assignment = Range & { roomId: string; specialist: string; off: Range[] };
type Problem = { id: string; startsAt: string; patient: string; specialist: string; problem: string };

const overlaps = (a: Range, startMinutes: number, endMinutes: number) => a.startMinutes < endMinutes && a.endMinutes > startMinutes;

function shiftDate(key: string, days: number) {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function dayLabel(key: string) {
  const label = new Date(`${key}T12:00:00`).toLocaleDateString("pl-PL", { day: "numeric", month: "long", year: "numeric" });
  return key === warsawDateKey() ? `Dziś · ${label}` : label;
}

function Dot({ className }: { className: string }) {
  return <span aria-hidden className={`mr-2 inline-block h-3 w-3 shrink-0 rounded-full ${className}`} />;
}

export function RoomsOccupancy({ locationId, onLocationChange }: { locationId: string; onLocationChange: (id: string) => void }) {
  const [date, setDate] = React.useState(() => warsawDateKey());
  const { data, isLoading } = useSWR(`/api/admin/rooms/occupancy?locationId=${locationId}&date=${date}`, fetcher, {
    refreshInterval: 30000,
  });
  const visits: Visit[] = data?.visits ?? [];
  const assignments: Assignment[] = data?.assignments ?? [];
  const problems: Problem[] = data?.problems ?? [];
  const rooms: Room[] = (data?.rooms ?? []).filter((r: Room) => r.isActive || visits.some((v) => v.roomId === r.id));
  const weekday: number = data?.weekday ?? 0;

  const openRanges = new Map<string, Range>(
    rooms.flatMap((room) => {
      const hours = room.openingHours.find((h) => h.weekday === weekday);
      return hours
        ? [[room.id, { startMinutes: timeToMinutes(hours.startTime), endMinutes: timeToMinutes(hours.endTime) }] as const]
        : [];
    }),
  );
  const shown = [...openRanges.values(), ...visits];
  const first = shown.length ? Math.floor(Math.min(...shown.map((r) => r.startMinutes)) / ROW_MINUTES) * ROW_MINUTES : 0;
  const last = shown.length ? Math.max(...shown.map((r) => r.endMinutes)) : 0;
  const rows = Array.from({ length: Math.max(0, Math.ceil((last - first) / ROW_MINUTES)) }, (_, i) => first + i * ROW_MINUTES);

  function cell(room: Room, start: number) {
    const end = start + ROW_MINUTES;
    const here = visits.filter((v) => v.roomId === room.id && overlaps(v, start, end));
    if (here.length) {
      return here.map((visit) => {
        // Dokładne godziny dopisujemy, gdy wizyta nie zaczyna się lub nie kończy równo z wierszem.
        const uneven = visit.startMinutes % ROW_MINUTES !== 0 || visit.endMinutes % ROW_MINUTES !== 0;
        return (
          <Link
            key={visit.id}
            href={`/admin/appointments/${visit.id}`}
            className="flex items-start py-0.5 hover:underline"
            title={[visit.patient, visit.service].filter(Boolean).join(" · ")}
          >
            <Dot className="mt-1 bg-red-500" />
            <span>
              {visit.patient ? "Wizyta" : "Rezerwacja czasu"} · {visit.specialist}
              {uneven ? (
                <span className="block text-xs text-zinc-500">
                  {minutesToTime(visit.startMinutes)}–{minutesToTime(visit.endMinutes)}
                </span>
              ) : null}
            </span>
          </Link>
        );
      });
    }
    const open = openRanges.get(room.id);
    if (!room.isActive || !open || start < open.startMinutes || start >= open.endMinutes) {
      return <span className="text-zinc-400">Niedostępny</span>;
    }
    const planned = assignments.filter(
      (a) => a.roomId === room.id && overlaps(a, start, end) && !a.off.some((o) => overlaps(o, start, end)),
    );
    if (planned.length) return <span>Termin u: {planned.map((a) => a.specialist).join(", ")}</span>;
    return (
      <span className="flex items-center">
        <Dot className="bg-green-500" />
        Wolny gabinet
      </span>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <RoomsLocationSelect locations={data?.locations ?? []} value={data?.locationId ?? ""} onChange={onLocationChange} />
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setDate((d) => shiftDate(d, -1))} aria-label="Poprzedni dzień">
            ‹
          </Button>
          <div className="min-w-44 text-center font-medium">{dayLabel(date)}</div>
          <Button variant="outline" size="sm" onClick={() => setDate((d) => shiftDate(d, 1))} aria-label="Następny dzień">
            ›
          </Button>
        </div>
        <Input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="w-44" aria-label="Wybierz dzień" />
        {date === warsawDateKey() ? null : (
          <Button variant="outline" onClick={() => setDate(warsawDateKey())}>
            Dzisiaj
          </Button>
        )}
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
      {rooms.length && !rows.length ? (
        <Card className="p-6 text-sm text-zinc-500">Tego dnia żaden gabinet nie jest dostępny.</Card>
      ) : null}

      {rows.length ? (
        <Card className="overflow-x-auto p-0">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b dark:border-white/10">
                <th className="sticky left-0 z-10 w-20 bg-white px-3 py-3 font-semibold dark:bg-zinc-950">Godzina</th>
                {rooms.map((room) => (
                  <th key={room.id} className="min-w-40 px-3 py-3 font-semibold">
                    {room.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((start) => (
                <tr key={start} className="border-b last:border-b-0 dark:border-white/10">
                  <th scope="row" className="sticky left-0 z-10 bg-white px-3 py-3 font-normal tabular-nums dark:bg-zinc-950">
                    {minutesToTime(start)}
                  </th>
                  {rooms.map((room) => (
                    <td key={room.id} className="px-3 py-3 align-top">
                      {cell(room, start)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ) : null}
    </div>
  );
}
