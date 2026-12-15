"use client";

import * as React from "react";
import Link from "next/link";
import useSWR from "swr";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const fetcher = (url: string) => fetch(url).then((response) => response.json());

const dateTime = new Intl.DateTimeFormat("pl-PL", {
  timeZone: "Europe/Warsaw",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

type Visit = { id: string; startsAt: string; serviceName: string };
type Change = {
  id: string;
  type: "CANCELED" | "RESCHEDULED";
  initiator: "PATIENT" | "CLINIC";
  createdAt: string;
  originalStartsAt: string;
  newStartsAt: string | null;
  minutesBefore: number;
  appointmentId: string;
  serviceName: string;
  actorName: string | null;
};
type Reliability = {
  ok: boolean;
  counts: {
    completed: number;
    canceledByPatient: number;
    rescheduledByPatient: number;
    noShow: number;
    canceledByClinic: number;
    rescheduledByClinic: number;
  };
  completed: Visit[];
  noShow: Visit[];
  changes: Change[];
};

type Kind = "completed" | "canceledByPatient" | "rescheduledByPatient" | "noShow" | "clinic";

const ROWS: Array<{ kind: Exclude<Kind, "clinic">; label: string; key: keyof Reliability["counts"] }> = [
  { kind: "completed", label: "Wizyty odbyte", key: "completed" },
  { kind: "canceledByPatient", label: "Wizyty odwołane przez pacjenta", key: "canceledByPatient" },
  { kind: "rescheduledByPatient", label: "Wizyty przełożone przez pacjenta", key: "rescheduledByPatient" },
  { kind: "noShow", label: "Nieobecności bez odwołania", key: "noShow" },
];

/** „3 dni przed terminem”, „5 godz. przed terminem”, „po terminie”. */
export function timeBeforeLabel(minutes: number) {
  if (minutes < 0) return "po planowanym terminie";
  if (minutes < 60) return `${minutes} min przed terminem`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} godz. przed terminem`;
  return `${Math.floor(hours / 24)} dni przed terminem`;
}

function ChangeList({ changes }: { changes: Change[] }) {
  if (changes.length === 0) return <p className="text-sm text-zinc-500">Brak zapisanych zdarzeń.</p>;
  return (
    <ul className="space-y-2">
      {changes.map((change) => (
        <li key={change.id} className="rounded-lg border border-zinc-200 p-2 text-sm dark:border-zinc-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link href={`/admin/appointments/${change.appointmentId}`} className="font-medium text-violet-700 hover:underline dark:text-violet-300">
              Wizyta: {dateTime.format(new Date(change.originalStartsAt))} · {change.serviceName}
            </Link>
            <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs dark:bg-zinc-800">
              {change.type === "CANCELED" ? "Odwołanie" : "Przełożenie"} · z inicjatywy {change.initiator === "PATIENT" ? "pacjenta" : "kliniki"}
            </span>
          </div>
          <div className="text-zinc-600 dark:text-zinc-300">
            {change.type === "CANCELED" ? "Odwołano" : "Przełożono"} {dateTime.format(new Date(change.createdAt))} · {timeBeforeLabel(change.minutesBefore)}
            {change.actorName ? ` · wpisał(a): ${change.actorName}` : ""}
          </div>
          {change.newStartsAt ? <div className="text-zinc-500">Nowy termin: {dateTime.format(new Date(change.newStartsAt))}</div> : null}
        </li>
      ))}
    </ul>
  );
}

function VisitList({ visits }: { visits: Visit[] }) {
  if (visits.length === 0) return <p className="text-sm text-zinc-500">Brak wizyt.</p>;
  return (
    <ul className="space-y-1.5">
      {visits.map((visit) => (
        <li key={visit.id} className="text-sm">
          <Link href={`/admin/appointments/${visit.id}`} className="text-violet-700 hover:underline dark:text-violet-300">
            {dateTime.format(new Date(visit.startsAt))} · {visit.serviceName}
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function PatientReliability({ patientId }: { patientId: string }) {
  const { data } = useSWR<Reliability>(`/api/admin/patients/${patientId}/reliability`, fetcher);
  const [open, setOpen] = React.useState<Kind | null>(null);
  if (!data?.ok) return null;
  const { counts } = data;

  const titles: Record<Kind, string> = {
    completed: "Wizyty odbyte",
    canceledByPatient: "Wizyty odwołane przez pacjenta",
    rescheduledByPatient: "Wizyty przełożone przez pacjenta",
    noShow: "Nieobecności bez odwołania",
    clinic: "Zmiany z inicjatywy kliniki",
  };

  return (
    <Card id="patient-reliability" className="space-y-3 p-4">
      <h2 className="text-base font-semibold">Odwołania i nieobecności</h2>
      <div className="overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
        <table className="w-full text-sm">
          <thead className="bg-zinc-50 text-left text-zinc-500 dark:bg-zinc-900">
            <tr>
              <th className="px-3 py-2 font-medium">Rodzaj wizyty</th>
              <th className="px-3 py-2 text-right font-medium">Liczba</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row) => (
              <tr
                key={row.kind}
                className="cursor-pointer border-t border-zinc-200 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900"
                onClick={() => setOpen(row.kind)}
              >
                <td className="px-3 py-2">
                  <button type="button" className="text-left text-violet-700 hover:underline dark:text-violet-300">
                    {row.label}
                  </button>
                </td>
                <td className="px-3 py-2 text-right font-semibold">{counts[row.key]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-zinc-500">
        Odwołania i przełożenia są zliczane od dnia wprowadzenia tej funkcji. Kliknij pozycję, aby zobaczyć szczegóły.{" "}
        {counts.canceledByClinic + counts.rescheduledByClinic > 0 ? (
          <button type="button" className="text-violet-700 hover:underline dark:text-violet-300" onClick={() => setOpen("clinic")}>
            Z inicjatywy kliniki: {counts.canceledByClinic} odwołanych, {counts.rescheduledByClinic} przełożonych.
          </button>
        ) : (
          "Zmian z inicjatywy kliniki brak."
        )}
      </p>

      <Dialog open={open !== null} onOpenChange={(next) => (!next ? setOpen(null) : undefined)}>
        <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{open ? titles[open] : ""}</DialogTitle>
          </DialogHeader>
          {open === "completed" ? <VisitList visits={data.completed} /> : null}
          {open === "noShow" ? <VisitList visits={data.noShow} /> : null}
          {open === "canceledByPatient" ? (
            <ChangeList changes={data.changes.filter((change) => change.type === "CANCELED" && change.initiator === "PATIENT")} />
          ) : null}
          {open === "rescheduledByPatient" ? (
            <ChangeList changes={data.changes.filter((change) => change.type === "RESCHEDULED" && change.initiator === "PATIENT")} />
          ) : null}
          {open === "clinic" ? <ChangeList changes={data.changes.filter((change) => change.initiator === "CLINIC")} /> : null}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
