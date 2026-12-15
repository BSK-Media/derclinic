"use client";

import * as React from "react";
import Link from "next/link";
import { useAskInitiator } from "@/components/confirm-provider";
import useSWR from "swr";
import { Input } from "@/components/ui/input";
import { AppointmentCalendar, startOfGrid } from "@/components/appointment-calendar";
import { useRouter } from "next/navigation";
import { appointmentStatusLabel, effectiveAppointmentStatus } from "@/lib/appointment-status";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";

const fetcher = (url: string) => fetch(url).then((response) => response.json());

const UNIT_LABELS: Record<string, string> = {
  ML: "ml",
  MG: "mg",
  G: "g",
  UNIT: "szt.",
  AMPULE: "amp.",
  BOTOX_UNIT: "j. botoksu",
};

function formatPreparations(consumptions: any[] | undefined) {
  if (!consumptions || consumptions.length === 0) return null;
  return consumptions
    .map((c) =>
      `${c.product?.name ?? "?"} × ${Number(c.quantity)} ${UNIT_LABELS[c.unit] ?? ""}`.trim(),
    )
    .join(", ");
}

function toDateInput(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function currentMonthRange() {
  const today = new Date();
  return {
    from: toDateInput(new Date(today.getFullYear(), today.getMonth(), 1)),
    to: toDateInput(new Date(today.getFullYear(), today.getMonth() + 1, 0)),
  };
}

type SpecialistAppointmentsPageProps = {
  searchParams?: {
    view?: string | string[];
  };
};

export default function SpecialistAppointmentsPage({
  searchParams,
}: SpecialistAppointmentsPageProps) {
  const router = useRouter();
  const [clock, setClock] = React.useState(() => new Date());
  const requestedView = Array.isArray(searchParams?.view)
    ? searchParams?.view[0]
    : searchParams?.view;
  const [view, setView] = React.useState<"list" | "calendar">(
    requestedView === "calendar" ? "calendar" : "list",
  );
  const [anchor, setAnchor] = React.useState(() => new Date());

  React.useEffect(() => {
    setView(requestedView === "calendar" ? "calendar" : "list");
  }, [requestedView]);

  const changeView = React.useCallback(
    (nextView: "list" | "calendar") => {
      setView(nextView);
      router.replace(`/specialist/appointments?view=${nextView}`, { scroll: false });
    },
    [router],
  );

  // Zakres danych dla widoku kalendarza (siatka 6 tygodni)
  const calendarRange = React.useMemo(() => {
    const from = startOfGrid(anchor);
    const to = new Date(from);
    to.setDate(to.getDate() + 42);
    return { from, to };
  }, [anchor]);

  const [from, setFrom] = React.useState(() => currentMonthRange().from);
  const [to, setTo] = React.useState(() => currentMonthRange().to);
  const [search, setSearch] = React.useState("");
  const askInitiator = useAskInitiator();
  const [updatingStatusId, setUpdatingStatusId] = React.useState<string | null>(null);
  const { data, isLoading, mutate } = useSWR(
    view === "calendar"
      ? `/api/specialist/appointments?from=${calendarRange.from.toISOString()}&to=${calendarRange.to.toISOString()}`
      : `/api/specialist/appointments?from=${from}&to=${to}`,
    fetcher,
  );

  const appointments = data?.appointments ?? [];

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return appointments;
    return appointments.filter((a: any) => {
      const serviceName = (a.customServiceName || a.service?.name || "").toLowerCase();
      return a.patient?.name?.toLowerCase().includes(q) || serviceName.includes(q);
    });
  }, [appointments, search]);

  React.useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  React.useEffect(() => {
    const range = currentMonthRange();
    setFrom(range.from);
    setTo(range.to);
  }, []);

  async function updateStatus(appointmentId: string, status: string) {
    if (status === "AWAITING") return;
    let changeInitiator: "PATIENT" | "CLINIC" | undefined;
    if (status === "CANCELED") {
      const picked = await askInitiator("cancel");
      if (!picked) return;
      changeInitiator = picked;
    }

    setUpdatingStatusId(appointmentId);
    try {
      const response = await fetch(`/api/specialist/appointments/${appointmentId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status, ...(changeInitiator ? { changeInitiator } : {}) }),
      });
      const result = await response.json().catch(() => ({}));

      if (!response.ok || !result?.ok) {
        toast.error(result?.message || "Nie udało się zmienić statusu wizyty.");
        return;
      }

      await mutate();
      toast.success("Status wizyty został zmieniony.");
    } catch {
      toast.error("Nie udało się zmienić statusu wizyty.");
    } finally {
      setUpdatingStatusId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Wizyty</h1>
        <div className="flex items-center gap-3">
          <div className="inline-flex rounded-xl border bg-white p-1 text-sm shadow-sm dark:bg-zinc-950">
            <button
              type="button"
              onClick={() => changeView("list")}
              className={
                "rounded-lg px-4 py-1.5 font-medium transition " +
                (view === "list"
                  ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900"
                  : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white")
              }
            >
              Lista
            </button>
            <button
              type="button"
              onClick={() => changeView("calendar")}
              className={
                "rounded-lg px-4 py-1.5 font-medium transition " +
                (view === "calendar"
                  ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900"
                  : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white")
              }
            >
              Kalendarz
            </button>
          </div>
        </div>
      </div>

      {view === "calendar" ? (
        <AppointmentCalendar
          anchor={anchor}
          onAnchorChange={setAnchor}
          appointments={appointments}
          isLoading={isLoading}
          showAddButton={false}
          onOpenAppointment={(id: string) => router.push(`/specialist/appointments/${id}`)}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-[220px] flex-1">
              <Input
                placeholder="Wyszukaj rezerwacje"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="flex items-center gap-2">
              <Input
                type="date"
                value={from}
                onChange={(event) => setFrom(event.target.value)}
                className="w-40"
              />
              <span className="text-zinc-400">–</span>
              <Input
                type="date"
                value={to}
                onChange={(event) => setTo(event.target.value)}
                className="w-40"
              />
            </div>
            <div className="text-sm text-zinc-500">
              {isLoading ? "Ładowanie…" : `Wyniki: ${filtered.length}`}
            </div>
          </div>

          <div className="rounded-2xl border bg-white shadow-sm dark:bg-zinc-950">
            <div className="overflow-auto">
              <table className="w-full text-sm">
                <thead className="border-b text-left text-xs uppercase text-zinc-500">
                  <tr>
                    <th className="p-3">Data</th>
                    <th className="p-3">Czas</th>
                    <th className="p-3">Pacjent</th>
                    <th className="p-3">Usługa</th>
                    <th className="hidden p-3 sm:table-cell">Notatka</th>
                    <th className="hidden p-3 sm:table-cell">Zużyte preparaty</th>
                    <th className="p-3">Status</th>
                    <th className="hidden p-3 sm:table-cell">Zmień status</th>
                    <th className="hidden p-3 sm:table-cell"></th>
                  </tr>
                </thead>
                <tbody>
                  {!isLoading && filtered.length === 0 ? (
                    <tr>
                      <td className="p-6 text-center text-zinc-500" colSpan={9}>
                        Brak wizyt.
                      </td>
                    </tr>
                  ) : null}
                  {filtered.map((appointment: any) => {
                    const isHistorical =
                      toDateInput(new Date(appointment.startsAt)) < toDateInput(clock);
                    const startHasPassed =
                      new Date(appointment.startsAt).getTime() <= clock.getTime();
                    const effectiveStatus =
                      appointment.approvalStatus === "REJECTED"
                        ? appointment.status
                        : effectiveAppointmentStatus(
                            appointment.status,
                            appointment.startsAt,
                            clock,
                          );
                    return (
                      <tr
                        key={appointment.id}
                        onClick={() => {
                          if (window.matchMedia("(max-width: 639px)").matches) {
                            router.push(`/specialist/appointments/${appointment.id}`);
                          }
                        }}
                        className={
                          "cursor-pointer border-t sm:cursor-default " +
                          (isHistorical
                            ? "bg-zinc-50 hover:bg-zinc-100 dark:bg-white/[0.03] dark:hover:bg-white/[0.06]"
                            : "hover:bg-zinc-50 dark:hover:bg-zinc-900/40")
                        }
                      >
                        <td className="p-3">
                          {new Date(appointment.startsAt).toLocaleDateString("pl-PL")}
                        </td>
                        <td className="p-3">
                          {new Date(appointment.startsAt).toLocaleTimeString("pl-PL", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </td>
                        <td className="p-3 font-medium">{appointment.patient.name}</td>
                        <td className="p-3">
                          {appointment.customServiceName || appointment.service.name}
                        </td>
                        <td className="hidden max-w-56 p-3 text-zinc-500 sm:table-cell">
                          <span className="line-clamp-2">{appointment.note?.trim() || "—"}</span>
                        </td>
                        <td className="hidden max-w-64 p-3 text-zinc-500 sm:table-cell">
                          <span className="line-clamp-2">
                            {formatPreparations(appointment.consumptions) ?? "—"}
                          </span>
                        </td>
                        <td className="p-3">
                          <div
                            className={
                              effectiveStatus === "AWAITING"
                                ? "inline-flex rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:bg-amber-500/10 dark:text-amber-300"
                                : undefined
                            }
                          >
                            {appointmentStatusLabel(effectiveStatus)}
                          </div>
                          {appointment.status === "COMPLETED" &&
                          (appointment as any).approvalStatus === "PENDING" ? (
                            <span className="mt-1 inline-block rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
                              Oczekuje na akceptację recepcji
                            </span>
                          ) : null}
                          {appointment.status === "COMPLETED" &&
                          (appointment as any).approvalStatus === "REJECTED" ? (
                            <span className="mt-1 inline-block rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800 dark:bg-red-500/10 dark:text-red-300">
                              Odrzucona - nie liczy się do rozliczenia
                            </span>
                          ) : null}
                        </td>
                        <td className="hidden min-w-52 p-3 sm:table-cell">
                          <Select
                            value={effectiveStatus ?? appointment.status}
                            onValueChange={(nextStatus) => updateStatus(appointment.id, nextStatus)}
                            disabled={updatingStatusId === appointment.id}
                          >
                            <SelectTrigger className="w-52">
                              <SelectValue placeholder="Wybierz status" />
                            </SelectTrigger>
                            <SelectContent>
                              {effectiveStatus === "AWAITING" ? (
                                <SelectItem value="AWAITING" disabled>
                                  Oczekujące — wybierz status końcowy
                                </SelectItem>
                              ) : !startHasPassed ? (
                                <SelectItem value="SCHEDULED">Zaplanowana</SelectItem>
                              ) : appointment.status === "SCHEDULED" ? (
                                <SelectItem value="SCHEDULED" disabled>
                                  Zaplanowana
                                </SelectItem>
                              ) : null}
                              <SelectItem value="COMPLETED">Zakończona</SelectItem>
                              <SelectItem value="CANCELED">Odwołana</SelectItem>
                              <SelectItem value="NO_SHOW">Nieobecność pacjenta</SelectItem>
                            </SelectContent>
                          </Select>
                        </td>
                        <td className="hidden p-3 text-right sm:table-cell">
                          <Link
                            className="underline"
                            href={`/specialist/appointments/${appointment.id}`}
                          >
                            Otwórz
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
