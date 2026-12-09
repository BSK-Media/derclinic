"use client";

import { isAdminLike } from "@/lib/roles";
import * as React from "react";
import useSWR from "swr";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ChevronDown, ChevronRight, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAuth } from "@/components/auth-provider";
import { SpecialistMonthSettlement } from "@/components/specialist-month-settlement";
import { EFFECTIVE_NOW, EffectiveFromSelect, effectiveFromValue, type EffectiveFromState } from "@/components/effective-from-select";
import { formatPLNFromGrosze } from "@/lib/money";
import { appointmentStatusLabel } from "@/lib/appointment-status";
import { SIDEBAR_PERMISSION_OPTIONS, type SidebarPermission } from "@/lib/sidebar-permissions";
import { SpecialistSchedule } from "@/components/specialist-schedule";

const fetcher = (url: string) => fetch(url).then((r) => r.json());

type RangeKey = "today" | "7d" | "30d" | "month" | "custom";

function toDateInput(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatMobileDate(value: string) {
  if (!value) return "";

  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return "";

  return new Intl.DateTimeFormat("pl-PL", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(year, month - 1, day));
}

function StatusBadge({ status }: { status: string }) {
  const cls =
    status === "COMPLETED"
      ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-100"
      : status === "SCHEDULED"
        ? "bg-sky-100 text-sky-800 hover:bg-sky-100"
        : status === "CANCELED"
          ? "bg-slate-200 text-slate-700 hover:bg-slate-200"
          : "bg-amber-100 text-amber-800 hover:bg-amber-100";
  return <Badge className={cls}>{appointmentStatusLabel(status)}</Badge>;
}

// Procent zastosowany przy wizycie i jego źródło, np. „55% · wyjątek od 05.12” albo „70% · ogólny”.
function appliedPercentLabel(a: { percent?: number; percentKind?: string; percentSince?: string | null }) {
  if (a.percent === undefined) return null;
  const since = a.percentSince
    ? ` od ${new Date(a.percentSince).toLocaleDateString("pl-PL", { day: "2-digit", month: "2-digit", year: "numeric" })}`
    : "";
  return `${a.percent}% · ${a.percentKind === "exception" ? "wyjątek" : "ogólny"}${since}`;
}

export default function SpecialistDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [tab, setTab] = React.useState<"overview" | "schedule" | "custom">("overview");
  const [range, setRange] = React.useState<RangeKey>("month");
  const now = React.useMemo(() => new Date(), []);
  const [from, setFrom] = React.useState(() =>
    toDateInput(new Date(now.getFullYear(), now.getMonth(), 1)),
  );
  const [to, setTo] = React.useState(() => toDateInput(now));
  const customRangeInvalid = range === "custom" && (!from || !to || from > to);
  const { user } = useAuth();
  // Wyniki kliniki (przychód, koszty, zysk) widzi administrator i manager. Recepcja rozlicza pracowników: widzi wynagrodzenia
  // i może zmieniać procenty oraz rozliczenie niestandardowe.
  const canSeeClinic = isAdminLike(user?.role);
  const canManagePay = canSeeClinic || user?.role === "RECEPTION";
  const canCustomSettle = user?.role === "ADMIN" || user?.role === "RECEPTION";

  const overviewQuery = React.useMemo(() => {
    const params = new URLSearchParams({ range });
    if (range === "custom") {
      params.set("from", from);
      params.set("to", to);
    }
    return params.toString();
  }, [range, from, to]);

  const { data, isLoading, mutate } = useSWR(
    customRangeInvalid ? null : `/api/admin/specialists/${id}/overview?${overviewQuery}`,
    fetcher,
  );
  const [decidingId, setDecidingId] = React.useState<string | null>(null);
  const [appointmentQuery, setAppointmentQuery] = React.useState("");
  const [appointmentDateFrom, setAppointmentDateFrom] = React.useState("");
  const [appointmentDateTo, setAppointmentDateTo] = React.useState("");
  const [appointmentService, setAppointmentService] = React.useState("ALL");
  const [mobileAppointmentFiltersOpen, setMobileAppointmentFiltersOpen] = React.useState(false);

  async function decide(appointmentId: string, action: "APPROVE" | "REJECT") {
    setDecidingId(appointmentId);
    try {
      const res = await fetch(`/api/admin/appointments/${appointmentId}/approve`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out?.ok) return toast.error(out?.message || "Nie udało się zapisać decyzji");
      toast.success(action === "APPROVE" ? "Wizyta zaakceptowana" : "Wizyta odrzucona");
      mutate();
    } finally {
      setDecidingId(null);
    }
  }
  const specialist = data?.specialist;
  const stats = data?.stats;
  const appointments: any[] = data?.appointments ?? [];
  const appointmentServices = React.useMemo(
    () =>
      Array.from(
        new Set(
          appointments
            .map((appointment) => appointment.customServiceName || appointment.service?.name)
            .filter(Boolean) as string[],
        ),
      ).sort((first, second) => first.localeCompare(second, "pl", { sensitivity: "base" })),
    [appointments],
  );
  const mobileAppointments = React.useMemo(() => {
    const normalizedQuery = appointmentQuery.trim().toLocaleLowerCase("pl");

    return appointments.filter((appointment) => {
      const startsAt = new Date(appointment.startsAt);
      const appointmentDate = toDateInput(startsAt);
      const serviceName = appointment.customServiceName || appointment.service?.name || "—";
      const searchableText = [
        appointment.patient?.name,
        serviceName,
        appointmentStatusLabel(appointment.status, appointment.startsAt),
        startsAt.toLocaleDateString("pl-PL"),
        ...(appointment.materials?.map((material: any) => material.productName) ?? []),
      ]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase("pl");

      const matchesQuery = !normalizedQuery || searchableText.includes(normalizedQuery);
      const matchesService = appointmentService === "ALL" || serviceName === appointmentService;
      const matchesDateFrom = !appointmentDateFrom || appointmentDate >= appointmentDateFrom;
      const matchesDateTo = !appointmentDateTo || appointmentDate <= appointmentDateTo;

      return matchesQuery && matchesService && matchesDateFrom && matchesDateTo;
    });
  }, [appointmentDateFrom, appointmentDateTo, appointmentQuery, appointmentService, appointments]);
  const activeMobileAppointmentFilters =
    Number(Boolean(appointmentDateFrom)) +
    Number(Boolean(appointmentDateTo)) +
    Number(appointmentService !== "ALL");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="h-16 w-16 overflow-hidden rounded-2xl bg-slate-200 ring-1 ring-black/5 dark:bg-white/10">
            {specialist?.avatarUrl ? (
              <img
                src={specialist.avatarUrl}
                alt={specialist.name}
                className="h-full w-full object-cover"
              />
            ) : null}
          </div>
          <div>
            <h1 className="text-2xl font-semibold">{specialist?.name ?? "Ładowanie..."}</h1>
            <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">
              {specialist?.specialization || specialist?.jobTitle || "—"}
            </p>
            <p className="text-xs text-slate-500">{specialist?.location || ""}</p>
          </div>
        </div>

        <Link
          href="/admin/specialists"
          className="text-sm text-emerald-700 underline underline-offset-2 dark:text-emerald-300"
        >
          ← Wróć do listy
        </Link>
      </div>

      {/* Zakładki: Przegląd / Grafik */}
      <div className="inline-flex rounded-2xl border border-white/60 bg-white/70 p-1 text-sm shadow-sm dark:border-white/10 dark:bg-[#0b1220]/55">
        <button
          type="button"
          onClick={() => setTab("overview")}
          className={
            "rounded-2xl px-4 py-1.5 font-medium " +
            (tab === "overview"
              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-200"
              : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white")
          }
        >
          Przegląd
        </button>
        <button
          type="button"
          onClick={() => setTab("schedule")}
          className={
            "rounded-2xl px-4 py-1.5 font-medium " +
            (tab === "schedule"
              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-200"
              : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white")
          }
        >
          Grafik
        </button>
        {canCustomSettle ? (
          <button
            type="button"
            onClick={() => setTab("custom")}
            className={
              "rounded-2xl px-4 py-1.5 font-medium " +
              (tab === "custom"
                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-200"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white")
            }
          >
            Rozliczenie niestandardowe
          </button>
        ) : null}
      </div>

      {tab === "custom" && canCustomSettle ? (
        <SpecialistMonthSettlement specialistId={id} payoutOnly={user?.role === "RECEPTION"} />
      ) : tab === "schedule" ? (
        <SpecialistSchedule specialistId={id} />
      ) : (
        <>
          {isAdminLike(user?.role) ? (
            <SidebarPermissionsSection
              specialistId={id}
              permissions={specialist?.sidebarPermissions}
              loading={isLoading}
              onSaved={() => mutate()}
            />
          ) : null}

          {/* Filtr zakresu — te same opcje co na liście rozliczeń specjalistów */}
          <div className="flex flex-wrap items-end gap-3">
            <div className="inline-flex flex-wrap rounded-2xl border border-white/60 bg-white/70 p-1 text-sm shadow-sm dark:border-white/10 dark:bg-[#0b1220]/55">
              {(
                [
                  { k: "today", label: "Dziś" },
                  { k: "7d", label: "7 dni" },
                  { k: "30d", label: "30 dni" },
                  { k: "month", label: "Ten miesiąc" },
                  { k: "custom", label: "Niestandardowe" },
                ] as const
              ).map((x) => (
                <button
                  key={x.k}
                  onClick={() => setRange(x.k)}
                  className={
                    "rounded-2xl px-4 py-1.5 font-medium " +
                    (range === x.k
                      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-200"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white")
                  }
                >
                  {x.label}
                </button>
              ))}
            </div>

            {range === "custom" ? (
              <>
                <div>
                  <div className="text-xs text-slate-500">Od</div>
                  <Input
                    type="date"
                    value={from}
                    onChange={(event) => setFrom(event.target.value)}
                    className="mt-1 w-44"
                  />
                </div>
                <div>
                  <div className="text-xs text-slate-500">Do</div>
                  <Input
                    type="date"
                    value={to}
                    onChange={(event) => setTo(event.target.value)}
                    className="mt-1 w-44"
                  />
                </div>
              </>
            ) : null}
          </div>

          {customRangeInvalid ? (
            <div className="text-sm text-red-600">Wybierz poprawny zakres dat.</div>
          ) : null}

          {/* Statystyki (z wizyt zakończonych) */}
          <div
            className={
              "grid gap-4 md:grid-cols-2 " + (canSeeClinic ? "xl:grid-cols-5" : "xl:grid-cols-2")
            }
          >
            <Card className="p-4">
              <div className="text-sm text-slate-500">Wizyty zakończone</div>
              <div className="mt-2 text-3xl font-semibold">
                {stats?.appointmentsCompleted ?? "—"}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                wszystkie w okresie: {stats?.appointmentsTotal ?? "—"}
              </div>
            </Card>
            {canManagePay ? (
              <>
                {canSeeClinic ? (
                <>
                <Card className="p-4">
                  <div className="text-sm text-slate-500">Przychód dla kliniki</div>
                  <div className="mt-2 text-3xl font-semibold">
                    {stats ? formatPLNFromGrosze(stats.revenue) : "—"}
                  </div>
                </Card>
                <Card className="p-4">
                  <div className="text-sm text-slate-500">Koszt materiałów i eksploatacji</div>
                  <div className="mt-2 text-3xl font-semibold">
                    {stats ? formatPLNFromGrosze(stats.materialCost) : "—"}
                  </div>
                </Card>
                </>
                ) : null}
                <Card className="p-4">
                  <div className="text-sm text-slate-500">Wynagrodzenie pracownika</div>
                  <div className="mt-2 text-3xl font-semibold">
                    {stats ? formatPLNFromGrosze(stats.payout) : "—"}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    {stats
                      ? (data?.appointments ?? []).some((a: any) => a.status === "COMPLETED" && a.percent !== stats.percent)
                        ? `liczone procentem z dnia wizyty (obecny: ${stats.percent}%)`
                        : `${stats.percent}% × (przychód − koszty)`
                      : "% × (przychód − materiały)"}
                  </div>
                </Card>
                {canSeeClinic ? (
                <Card className="p-4">
                  <div className="text-sm text-slate-500">Zysk kliniki</div>
                  <div className="mt-2 text-3xl font-semibold">
                    {stats ? formatPLNFromGrosze(stats.profit) : "—"}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    przychód − koszty − wynagrodzenie
                  </div>
                </Card>
                ) : null}
              </>
            ) : null}
          </div>

          {isAdminLike(user?.role) ? (
            <>
              <WarehousesSection
                specialistId={id}
                assignedLocationId={specialist?.assignedLocation?.id}
              />
              <LocationsSection
                specialistId={id}
                assignedLocationId={specialist?.assignedLocation?.id}
                onSaved={() => mutate()}
              />
            </>
          ) : null}

          {canManagePay ? (
            <>
              <PayoutPercentSection
                specialistId={id}
                percent={stats?.percent}
                onSaved={() => mutate()}
              />
              <ServicePercentsSection specialistId={id} onChanged={() => mutate()} />
            </>
          ) : null}

          {/* Historia wizyt */}
          <Card className="overflow-hidden">
            <div className="border-b p-4">
              <div className="font-medium">Historia wizyt</div>
              <div className="mt-1 text-xs text-slate-500">
                {canSeeClinic
                  ? "Kwoty: przychód (cena wizyty), materiały (zużyte produkty × ich cena sprzedaży), eksploatacja (stały koszt zabiegu), wypłata = (przychód − materiały − eksploatacja) × procent pracownika. Do statystyk i wypłaty liczą się tylko wizyty zakończone i zaakceptowane."
                  : "Do statystyk liczą się tylko wizyty zakończone i zaakceptowane."}
              </div>
            </div>
            <div className="space-y-3 border-b p-4 md:hidden">
              <div className="flex items-stretch gap-2">
                <Input
                  value={appointmentQuery}
                  onChange={(event) => setAppointmentQuery(event.target.value)}
                  placeholder="Szukaj pacjenta lub zabiegu..."
                  className="min-w-0 flex-1 rounded-xl text-base"
                />
                <Button
                  type="button"
                  variant="outline"
                  className="relative h-10 w-11 shrink-0 px-0"
                  onClick={() => setMobileAppointmentFiltersOpen((open) => !open)}
                  aria-label="Pokaż filtry historii wizyt"
                  aria-expanded={mobileAppointmentFiltersOpen}
                >
                  <SlidersHorizontal className="h-4 w-4" />
                  {activeMobileAppointmentFilters > 0 ? (
                    <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-600 px-1 text-[10px] font-semibold text-white">
                      {activeMobileAppointmentFilters}
                    </span>
                  ) : null}
                </Button>
              </div>

              {mobileAppointmentFiltersOpen ? (
                <div className="w-full min-w-0 max-w-full space-y-4 overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-lg dark:border-white/10 dark:bg-[#0b1220]">
                  <div className="w-full min-w-0 space-y-4">
                    <div className="w-full min-w-0 max-w-full space-y-2 overflow-hidden">
                      <Label htmlFor="appointment-date-from">Data od</Label>
                      <div className="relative h-12 w-full min-w-0 max-w-full overflow-hidden rounded-xl border border-zinc-200 bg-white focus-within:ring-2 focus-within:ring-zinc-400 dark:border-zinc-800 dark:bg-zinc-950 dark:focus-within:ring-zinc-700">
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 flex items-center justify-center px-10 text-center text-base text-zinc-950 dark:text-zinc-50"
                        >
                          {formatMobileDate(appointmentDateFrom)}
                        </span>
                        <Input
                          id="appointment-date-from"
                          type="date"
                          value={appointmentDateFrom}
                          onChange={(event) => setAppointmentDateFrom(event.target.value)}
                          max={appointmentDateTo || undefined}
                          className="absolute inset-0 h-full w-full cursor-pointer rounded-none border-0 bg-transparent p-0 opacity-0 focus:ring-0"
                        />
                      </div>
                    </div>
                    <div className="w-full min-w-0 max-w-full space-y-2 overflow-hidden">
                      <Label htmlFor="appointment-date-to">Data do</Label>
                      <div className="relative h-12 w-full min-w-0 max-w-full overflow-hidden rounded-xl border border-zinc-200 bg-white focus-within:ring-2 focus-within:ring-zinc-400 dark:border-zinc-800 dark:bg-zinc-950 dark:focus-within:ring-zinc-700">
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 flex items-center justify-center px-10 text-center text-base text-zinc-950 dark:text-zinc-50"
                        >
                          {formatMobileDate(appointmentDateTo)}
                        </span>
                        <Input
                          id="appointment-date-to"
                          type="date"
                          value={appointmentDateTo}
                          onChange={(event) => setAppointmentDateTo(event.target.value)}
                          min={appointmentDateFrom || undefined}
                          className="absolute inset-0 h-full w-full cursor-pointer rounded-none border-0 bg-transparent p-0 opacity-0 focus:ring-0"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label>Zabieg</Label>
                    <Select value={appointmentService} onValueChange={setAppointmentService}>
                      <SelectTrigger>
                        <SelectValue placeholder="Wszystkie zabiegi" />
                      </SelectTrigger>
                      <SelectContent className="w-[var(--radix-select-trigger-width)] max-w-[calc(100vw-2rem)] !bg-white dark:!bg-[#0b1220]">
                        <SelectItem value="ALL">Wszystkie zabiegi</SelectItem>
                        {appointmentServices.map((serviceName) => (
                          <SelectItem
                            key={serviceName}
                            value={serviceName}
                            className="min-w-0 whitespace-normal break-words [&>span]:whitespace-normal [&>span]:break-words"
                          >
                            {serviceName}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setAppointmentDateFrom("");
                        setAppointmentDateTo("");
                        setAppointmentService("ALL");
                      }}
                      disabled={activeMobileAppointmentFilters === 0}
                    >
                      Wyczyść filtry
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => setMobileAppointmentFiltersOpen(false)}
                    >
                      Pokaż wyniki
                    </Button>
                  </div>
                </div>
              ) : null}

              {!isLoading ? (
                <div className="text-xs text-slate-500">
                  Liczba wizyt: {mobileAppointments.length}
                </div>
              ) : null}
            </div>
            <div className="space-y-3 p-4 md:hidden">
              {isLoading ? (
                <div className="rounded-2xl border bg-white p-5 text-center text-sm text-slate-500 dark:bg-[#0b1220]">
                  Ładowanie...
                </div>
              ) : null}
              {!isLoading && appointments.length === 0 ? (
                <div className="rounded-2xl border bg-white p-5 text-center text-sm text-slate-500 dark:bg-[#0b1220]">
                  Brak wizyt w wybranym okresie.
                </div>
              ) : null}
              {!isLoading && appointments.length > 0 && mobileAppointments.length === 0 ? (
                <div className="rounded-2xl border bg-white p-5 text-center text-sm text-slate-500 dark:bg-[#0b1220]">
                  Brak wizyt pasujących do wyszukiwania lub wybranych filtrów.
                </div>
              ) : null}
              {mobileAppointments.map((a) => {
                const startsAt = new Date(a.startsAt);

                return (
                  <div
                    key={a.id}
                    className="rounded-2xl border bg-white p-4 shadow-sm dark:bg-[#0b1220]"
                  >
                    <div className="flex min-w-0 items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="text-base font-semibold text-slate-950 dark:text-slate-50">
                          {a.patient?.name ?? "—"}
                        </div>
                        <div className="mt-2 text-xs font-medium uppercase tracking-wide text-slate-500">
                          Zabieg
                        </div>
                        <div className="mt-0.5 break-words text-sm leading-5 text-slate-700 dark:text-slate-200">
                          {a.customServiceName || a.service?.name || "—"}
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-col items-end gap-2 text-right">
                        <div className="whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">
                          <div>
                            {startsAt.toLocaleDateString("pl-PL", {
                              day: "2-digit",
                              month: "2-digit",
                              year: "numeric",
                            })}
                          </div>
                          <div className="mt-0.5">
                            {startsAt.toLocaleTimeString("pl-PL", {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </div>
                        </div>
                        <Link
                          href={`/admin/appointments/${a.id}`}
                          title="Szczegóły wizyty"
                          aria-label="Szczegóły wizyty"
                          className="inline-flex h-9 w-9 items-center justify-center rounded-xl border text-slate-500 transition hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-white/5"
                        >
                          <ChevronRight className="h-5 w-5" />
                        </Link>
                      </div>
                    </div>

                    {a.materials?.length ? (
                      <div className="mt-3 border-t pt-3 text-xs leading-5 text-slate-500">
                        {a.materials.map((m: any) => `${m.productName} × ${m.quantity}`).join(", ")}
                      </div>
                    ) : null}

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                      <div>
                        <StatusBadge status={a.status} />
                        {a.status === "COMPLETED" && a.approvalStatus === "PENDING" ? (
                          <div className="mt-1 text-xs text-amber-600">do akceptacji</div>
                        ) : null}
                        {a.status === "COMPLETED" && a.approvalStatus === "REJECTED" ? (
                          <div className="mt-1 text-xs text-red-600">odrzucona</div>
                        ) : null}
                      </div>

                      {a.status === "COMPLETED" && a.approvalStatus === "PENDING" ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            title="Zaakceptuj wizytę"
                            aria-label="Zaakceptuj wizytę"
                            onClick={() => decide(a.id, "APPROVE")}
                            disabled={decidingId === a.id}
                            className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300 dark:hover:bg-emerald-500/20"
                          >
                            ✓
                          </button>
                          <button
                            type="button"
                            title="Odrzuć wizytę"
                            aria-label="Odrzuć wizytę"
                            onClick={() => decide(a.id, "REJECT")}
                            disabled={decidingId === a.id}
                            className="flex h-9 w-9 items-center justify-center rounded-xl border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 disabled:opacity-50 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300 dark:hover:bg-red-500/20"
                          >
                            ✕
                          </button>
                        </div>
                      ) : null}
                    </div>

                    {!canSeeClinic && canManagePay ? (
                      <div className="mt-3 flex items-center justify-between rounded-xl border border-slate-200 p-3 text-sm dark:border-white">
                        <span className="text-slate-500">Wypłata</span>
                        <span className="text-right">
                          <span className="font-semibold tabular-nums">{formatPLNFromGrosze(a.payout)}</span>
                          <span className="block text-[11px] text-slate-500">{appliedPercentLabel(a)}</span>
                        </span>
                      </div>
                    ) : null}
                    {canSeeClinic ? (
                      <div className="relative mt-3 grid grid-cols-2 overflow-hidden rounded-xl border border-slate-200 text-sm dark:border-white">
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-y-0 left-1/2 z-10 w-px -translate-x-1/2 bg-slate-200 dark:bg-white"
                        />
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-0 top-1/2 z-10 h-px -translate-y-1/2 bg-slate-200 dark:bg-white"
                        />
                        <div className="p-3">
                          <div className="text-xs text-slate-500">Przychód</div>
                          <div className="mt-1 font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
                            {formatPLNFromGrosze(a.revenue)}
                          </div>
                        </div>
                        <div className="p-3 text-right">
                          <div className="text-xs text-slate-500">Materiały</div>
                          <div className="mt-1 font-semibold tabular-nums">
                            {formatPLNFromGrosze(a.materialCost)}
                          </div>
                          {a.operatingCost > 0 ? (
                            <div className="text-[11px] text-slate-500">+ eksploatacja {formatPLNFromGrosze(a.operatingCost)}</div>
                          ) : null}
                        </div>
                        <div className="p-3">
                          <div className="text-xs text-slate-500">Baza</div>
                          <div className="mt-1 font-semibold tabular-nums">
                            {formatPLNFromGrosze(a.base)}
                          </div>
                        </div>
                        <div className="p-3 text-right">
                          <div className="text-xs text-slate-500">Wypłata</div>
                          <div className="mt-1 font-semibold tabular-nums">
                            {formatPLNFromGrosze(a.payout)}
                          </div>
                          <div className="text-[11px] text-slate-500">{appliedPercentLabel(a)}</div>
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-slate-500 dark:bg-white/5">
                  <tr>
                    <th className="p-3">Data</th>
                    <th className="p-3">Pacjent</th>
                    <th className="p-3">Zabieg</th>
                    <th className="p-3">Status</th>
                    {canSeeClinic ? (
                      <>
                        <th className="p-3 text-right">Przychód</th>
                        <th className="p-3 text-right">Materiały</th>
                        <th className="p-3 text-right">Eksploatacja</th>
                        <th className="p-3 text-right">Baza (przychód − materiały − eksploatacja)</th>
                      </>
                    ) : null}
                    {canManagePay ? <th className="p-3 text-right">Wypłata</th> : null}
                    <th className="w-32 p-3 text-right">Akcje</th>
                  </tr>
                </thead>
                <tbody>
                  {isLoading && (
                    <tr>
                      <td className="p-4 text-slate-500" colSpan={canSeeClinic ? 10 : canManagePay ? 6 : 5}>
                        Ładowanie...
                      </td>
                    </tr>
                  )}
                  {!isLoading && appointments.length === 0 && (
                    <tr>
                      <td className="p-4 text-slate-500" colSpan={canSeeClinic ? 10 : canManagePay ? 6 : 5}>
                        Brak wizyt w wybranym okresie.
                      </td>
                    </tr>
                  )}
                  {appointments.map((a) => (
                    <tr key={a.id} className="border-t align-top">
                      <td className="whitespace-nowrap p-3">
                        {new Date(a.startsAt).toLocaleString("pl-PL", {
                          dateStyle: "short",
                          timeStyle: "short",
                        })}
                      </td>
                      <td className="p-3">{a.patient?.name ?? "—"}</td>
                      <td className="p-3">
                        <div>{a.customServiceName || a.service?.name || "—"}</div>
                        {a.materials?.length ? (
                          <div className="mt-1 text-xs text-slate-500">
                            {a.materials
                              .map((m: any) => `${m.productName} × ${m.quantity}`)
                              .join(", ")}
                          </div>
                        ) : null}
                      </td>
                      <td className="p-3">
                        <StatusBadge status={a.status} />
                        {a.status === "COMPLETED" && a.approvalStatus === "PENDING" ? (
                          <div className="mt-1 text-xs text-amber-600">do akceptacji</div>
                        ) : null}
                        {a.status === "COMPLETED" && a.approvalStatus === "REJECTED" ? (
                          <div className="mt-1 text-xs text-red-600">odrzucona</div>
                        ) : null}
                      </td>
                      {canSeeClinic ? (
                        <>
                          <td className="p-3 text-right tabular-nums">
                            {formatPLNFromGrosze(a.revenue)}
                          </td>
                          <td className="p-3 text-right tabular-nums">
                            {formatPLNFromGrosze(a.materialCost)}
                          </td>
                          <td className="p-3 text-right tabular-nums">
                            {formatPLNFromGrosze(a.operatingCost ?? 0)}
                          </td>
                          <td className="p-3 text-right tabular-nums">
                            {formatPLNFromGrosze(a.base)}
                          </td>
                        </>
                      ) : null}
                      {canManagePay ? (
                        <td className="p-3 text-right font-medium tabular-nums">
                          {formatPLNFromGrosze(a.payout)}
                          <div className="text-[11px] font-normal text-slate-500">{appliedPercentLabel(a)}</div>
                        </td>
                      ) : null}
                      <td className="p-3">
                        <div className="flex items-center justify-end gap-1">
                          {a.status === "COMPLETED" && a.approvalStatus === "PENDING" ? (
                            <>
                              <button
                                type="button"
                                title="Zaakceptuj wizytę"
                                onClick={() => decide(a.id, "APPROVE")}
                                disabled={decidingId === a.id}
                                className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300 dark:hover:bg-emerald-500/20"
                              >
                                ✓
                              </button>
                              <button
                                type="button"
                                title="Odrzuć wizytę"
                                onClick={() => decide(a.id, "REJECT")}
                                disabled={decidingId === a.id}
                                className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 disabled:opacity-50 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300 dark:hover:bg-red-500/20"
                              >
                                ✕
                              </button>
                            </>
                          ) : null}
                          <Link
                            href={`/admin/appointments/${a.id}`}
                            title="Szczegóły wizyty"
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10"
                          >
                            👁
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

function WarehousesSection({
  specialistId,
  assignedLocationId,
}: {
  specialistId: string;
  assignedLocationId?: string;
}) {
  const { data, mutate, isLoading } = useSWR(
    assignedLocationId
      ? `/api/admin/specialists/${specialistId}/warehouses?locationId=${encodeURIComponent(assignedLocationId)}`
      : null,
    fetcher,
  );
  const warehouses: Array<{ id: string; name: string }> = data?.warehouses ?? [];
  const assignedIds: string[] = data?.assignedIds ?? [];
  const [savingId, setSavingId] = React.useState<string | null>(null);

  async function toggle(warehouseId: string, assigned: boolean) {
    setSavingId(warehouseId);
    try {
      const res = await fetch(`/api/admin/specialists/${specialistId}/warehouses`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ warehouseId, assigned }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out?.ok) return toast.error(out?.message || "Nie udało się zapisać");
      toast.success(assigned ? "Przypisano magazyn" : "Odpisano magazyn");
      mutate();
    } finally {
      setSavingId(null);
    }
  }

  return (
    <Card className="space-y-3 p-4">
      <div>
        <div className="font-medium">Przypisane magazyny</div>
        <div className="mt-1 text-xs text-slate-500">
          Pracownik może rejestrować zużycie preparatów wyłącznie z przypisanych tu magazynów.
          Kliknij, aby przypisać/odpisać.
        </div>
      </div>
      {isLoading ? <div className="text-sm text-slate-500">Ładowanie...</div> : null}
      <div className="flex flex-wrap gap-2">
        {warehouses.map((w) => {
          const assigned = assignedIds.includes(w.id);
          return (
            <button
              key={w.id}
              type="button"
              disabled={savingId === w.id}
              onClick={() => toggle(w.id, !assigned)}
              className={
                "rounded-full border px-3 py-1.5 text-sm transition disabled:opacity-60 " +
                (assigned
                  ? "border-emerald-300 bg-emerald-100 font-medium text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200"
                  : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10")
              }
            >
              {assigned ? "✓ " : ""}
              {w.name}
            </button>
          );
        })}
      </div>
      {!isLoading && assignedIds.length === 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          Brak przypisanych magazynów — pracownik nie będzie mógł rejestrować zużycia preparatów.
        </div>
      ) : null}
    </Card>
  );
}

function LocationsSection({
  specialistId,
  assignedLocationId,
  onSaved,
}: {
  specialistId: string;
  assignedLocationId?: string;
  onSaved: () => void;
}) {
  const { data, isLoading } = useSWR("/api/admin/locations", fetcher);
  const locations: Array<{ id: string; name: string }> = data?.locations ?? [];
  const [savingId, setSavingId] = React.useState<string | null>(null);

  async function assign(locationId: string) {
    if (!assignedLocationId || locationId === assignedLocationId) return;

    setSavingId(locationId);
    try {
      const res = await fetch(`/api/admin/users/${specialistId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ locationId }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out?.ok) {
        return toast.error(out?.message || "Nie udało się przypisać lokalizacji");
      }

      toast.success("Przypisano lokalizację");
      onSaved();
    } finally {
      setSavingId(null);
    }
  }

  return (
    <Card className="space-y-3 p-4">
      <div>
        <div className="font-medium">Przypisana lokalizacja</div>
        <div className="mt-1 text-xs text-slate-500">
          Pracownik widzi dane placówki przypisanej w tej sekcji. Kliknij inną lokalizację, aby
          przenieść do niej pracownika.
        </div>
      </div>
      {isLoading || !assignedLocationId ? (
        <div className="text-sm text-slate-500">Ładowanie...</div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {locations.map((location) => {
          const assigned = location.id === assignedLocationId;
          return (
            <button
              key={location.id}
              type="button"
              disabled={savingId !== null || !assignedLocationId}
              onClick={() => assign(location.id)}
              className={
                "rounded-full border px-3 py-1.5 text-sm transition disabled:opacity-60 " +
                (assigned
                  ? "border-emerald-300 bg-emerald-100 font-medium text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200"
                  : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10")
              }
            >
              {assigned ? "✓ " : ""}
              {location.name}
            </button>
          );
        })}
      </div>
      {!isLoading && locations.length === 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          Brak aktywnych lokalizacji do przypisania.
        </div>
      ) : null}
    </Card>
  );
}

function SidebarPermissionsSection({
  specialistId,
  permissions,
  loading,
  onSaved,
}: {
  specialistId: string;
  permissions?: SidebarPermission[];
  loading: boolean;
  onSaved: () => void;
}) {
  const [selected, setSelected] = React.useState<SidebarPermission[]>([]);
  const [saving, setSaving] = React.useState(false);
  const [mobileExpanded, setMobileExpanded] = React.useState(false);
  const ready = permissions !== undefined;

  React.useEffect(() => {
    if (permissions) setSelected(permissions);
  }, [permissions]);

  React.useEffect(() => {
    setMobileExpanded(false);
  }, [specialistId]);

  function toggle(permission: SidebarPermission) {
    setSelected((current) =>
      current.includes(permission)
        ? current.filter((item) => item !== permission)
        : SIDEBAR_PERMISSION_OPTIONS.map((item) => item.key).filter(
            (item) => item === permission || current.includes(item),
          ),
    );
  }

  async function save() {
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/specialists/${specialistId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sidebarPermissions: selected }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out?.ok) {
        toast.error(out?.message || "Nie udało się zapisać uprawnień");
        return;
      }

      toast.success("Zapisano uprawnienia do panelu");
      onSaved();
    } catch {
      toast.error("Nie udało się zapisać uprawnień");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="overflow-hidden">
      <button
        type="button"
        aria-expanded={mobileExpanded}
        aria-controls="sidebar-permissions-content"
        onClick={() => setMobileExpanded((current) => !current)}
        className="flex w-full items-center justify-between gap-4 p-4 text-left md:hidden"
      >
        <span className="font-medium">Dostęp do lewego panelu</span>
        <ChevronDown
          aria-hidden="true"
          className={
            "h-5 w-5 shrink-0 text-slate-500 transition-transform duration-200 " +
            (mobileExpanded ? "rotate-180" : "")
          }
        />
      </button>

      <div className="hidden border-b p-4 md:block">
        <div className="font-medium">Dostęp do lewego panelu</div>
        <div className="mt-1 text-xs text-slate-500">
          Zaznacz sekcje, które ten pracownik może widzieć i otwierać. Administrator zawsze ma
          dostęp do wszystkich sekcji.
        </div>
      </div>

      <div
        id="sidebar-permissions-content"
        className={
          (mobileExpanded ? "block" : "hidden") + " space-y-4 border-t p-4 md:block md:border-t-0"
        }
      >
        <div className="text-xs text-slate-500 md:hidden">
          Zaznacz sekcje, które ten pracownik może widzieć i otwierać. Administrator zawsze ma
          dostęp do wszystkich sekcji.
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SIDEBAR_PERMISSION_OPTIONS.map((item) => {
            const checked = selected.includes(item.key);
            return (
              <button
                key={item.key}
                type="button"
                role="checkbox"
                aria-checked={checked}
                disabled={loading || saving || !ready}
                onClick={() => toggle(item.key)}
                className={
                  "flex items-center gap-3 rounded-2xl border px-4 py-3 text-left text-sm font-medium transition " +
                  (checked
                    ? "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-100"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10")
                }
              >
                <span
                  className={
                    "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-xs " +
                    (checked
                      ? "border-emerald-600 bg-emerald-600 text-white"
                      : "border-slate-300 bg-white text-transparent dark:border-white/20 dark:bg-transparent")
                  }
                >
                  ✓
                </span>
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex justify-end">
          <Button onClick={save} disabled={loading || saving || !ready}>
            {saving ? "Zapisywanie..." : "Zapisz uprawnienia"}
          </Button>
        </div>
      </div>
    </Card>
  );
}

type ServicePercentRow = {
  id: string;
  name: string;
  category: string | null;
  overridePercent: number | null;
  effectivePercent: number;
};

function ServicePercentsSection({ specialistId, onChanged }: { specialistId: string; onChanged: () => void }) {
  const { data, mutate, isLoading } = useSWR<{
    ok: boolean;
    generalPercent: number;
    services: ServicePercentRow[];
    message?: string;
  }>(`/api/admin/specialists/${specialistId}/service-percents`, fetcher);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [value, setValue] = React.useState("");
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [query, setQuery] = React.useState("");
  const [effective, setEffective] = React.useState<EffectiveFromState>(EFFECTIVE_NOW);
  // true = edytowany wiersz to usunięcie wyjątku (z wyborem, od kiedy wraca procent ogólny)
  const [removing, setRemoving] = React.useState(false);

  const services = data?.services ?? [];
  const filtered = query.trim()
    ? services.filter((service) => service.name.toLocaleLowerCase("pl").includes(query.trim().toLocaleLowerCase("pl")))
    : services;
  const exceptions = services.filter((service) => service.overridePercent !== null).length;

  async function save(serviceId: string, percent: number | null) {
    const effectiveFrom = effectiveFromValue(effective);
    if (!effectiveFrom) return toast.error("Wybierz datę, od której obowiązuje zmiana");
    setBusyId(serviceId);
    try {
      const res = await fetch(`/api/admin/specialists/${specialistId}/service-percents`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ serviceId, percent, effectiveFrom }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out?.ok) return toast.error(out?.message || "Nie udało się zapisać procentu");
      toast.success(percent === null ? "Usunięto wyjątek — obowiązuje procent ogólny" : "Zapisano wyjątek procentowy");
      setEditingId(null);
      setRemoving(false);
      await mutate();
      onChanged();
    } finally {
      setBusyId(null);
    }
  }

  function startEdit(service: ServicePercentRow, remove = false) {
    setEffective(EFFECTIVE_NOW);
    setRemoving(remove);
    setEditingId(service.id);
    setValue(String(service.overridePercent ?? service.effectivePercent));
  }

  function submit(serviceId: string) {
    const n = Number(value.replace(",", "."));
    if (!Number.isInteger(n) || n < 0 || n > 100) {
      return toast.error("Podaj procent jako liczbę całkowitą od 0 do 100.");
    }
    void save(serviceId, n);
  }

  return (
    <Card className="space-y-3 p-4">
      <div>
        <div className="font-medium">Zabiegi specjalisty i ich procenty</div>
        <div className="mt-1 text-xs text-slate-500">
          Lista zabiegów przypisanych do tego specjalisty. Domyślnie każdy zabieg rozlicza się według procentu
          ogólnego{data ? ` (${data.generalPercent}%)` : ""}. Przy wybranym zabiegu możesz dodać wyjątek z innym
          procentem — nadpisuje on procent ogólny tylko dla tego zabiegu.
          {exceptions > 0 ? ` Wyjątków: ${exceptions}.` : ""}
        </div>
      </div>

      {services.length > 8 ? (
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Szukaj zabiegu…"
          className="max-w-sm"
        />
      ) : null}

      {isLoading ? <div className="text-sm text-slate-500">Ładowanie…</div> : null}
      {!isLoading && data?.ok && services.length === 0 ? (
        <div className="text-sm text-slate-500">
          Do tego specjalisty nie są przypisane żadne zabiegi. Przypisz je w zakładce Zabiegi i procedury.
        </div>
      ) : null}
      {!isLoading && data && !data.ok ? (
        <div className="text-sm text-red-600">{data.message || "Nie udało się pobrać zabiegów."}</div>
      ) : null}

      {filtered.length > 0 ? (
        <ul className="divide-y rounded-xl border">
          {filtered.map((service) => {
            const editing = editingId === service.id;
            const hasException = service.overridePercent !== null;
            return (
              <li key={service.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{service.name}</div>
                  {service.category ? <div className="truncate text-xs text-slate-500">{service.category}</div> : null}
                </div>

                {editing && removing ? (
                  <div className="flex flex-wrap items-end gap-3">
                    <EffectiveFromSelect value={effective} onChange={setEffective} />
                    <Button size="sm" onClick={() => void save(service.id, null)} disabled={busyId === service.id}>
                      Usuń wyjątek
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => { setEditingId(null); setRemoving(false); }} disabled={busyId === service.id}>
                      Anuluj
                    </Button>
                  </div>
                ) : editing ? (
                  <div className="flex flex-wrap items-end gap-3">
                    <Input
                      className="h-9 w-20"
                      value={value}
                      onChange={(e) => setValue(e.target.value)}
                      inputMode="numeric"
                      autoFocus
                      onFocus={(e) => e.target.select()}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") submit(service.id);
                        if (e.key === "Escape") setEditingId(null);
                      }}
                    />
                    <span className="text-sm text-slate-500">%</span>
                    <EffectiveFromSelect value={effective} onChange={setEffective} />
                    <Button size="sm" onClick={() => submit(service.id)} disabled={busyId === service.id}>
                      Zapisz
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setEditingId(null)} disabled={busyId === service.id}>
                      Anuluj
                    </Button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold tabular-nums">{service.effectivePercent}%</span>
                    {hasException ? (
                      <Badge variant="outline" className="border-amber-300 text-amber-700">
                        wyjątek
                      </Badge>
                    ) : (
                      <span className="text-xs text-slate-400">ogólny</span>
                    )}
                    <Button size="sm" variant="outline" onClick={() => startEdit(service)}>
                      {hasException ? "Zmień" : "Dodaj wyjątek"}
                    </Button>
                    {hasException ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => startEdit(service, true)}
                        disabled={busyId === service.id}
                      >
                        Usuń wyjątek
                      </Button>
                    ) : null}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
    </Card>
  );
}

function PayoutPercentSection({
  specialistId,
  percent,
  onSaved,
}: {
  specialistId: string;
  percent: number | undefined;
  onSaved: () => void;
}) {
  const [value, setValue] = React.useState<string>("");
  const [saving, setSaving] = React.useState(false);
  const [effective, setEffective] = React.useState<EffectiveFromState>(EFFECTIVE_NOW);

  React.useEffect(() => {
    if (percent !== undefined) setValue(String(percent));
  }, [percent]);

  async function save() {
    const n = Number(value.replace(",", "."));
    if (!Number.isInteger(n) || n < 0 || n > 100) {
      return toast.error("Podaj procent jako liczbę całkowitą od 0 do 100.");
    }
    const effectiveFrom = effectiveFromValue(effective);
    if (!effectiveFrom) return toast.error("Wybierz datę, od której obowiązuje zmiana");
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/specialists/${specialistId}/payout-percent`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ payoutPercent: n, effectiveFrom }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out?.ok) return toast.error(out?.message || "Nie udało się zapisać procentu");
      toast.success("Zapisano procent pracownika");
      onSaved();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="space-y-3 p-4">
      <div>
        <div className="font-medium">Procent od zabiegów</div>
        <div className="mt-1 text-xs text-slate-500">
          Rozliczenie: (przychód z zabiegu − koszt zużytych materiałów) × procent pracownika. To jest
          procent ogólny, obowiązuje dla wszystkich zabiegów tego pracownika, chyba że dla danego zabiegu
          ustawisz wyjątek poniżej (wyjątek nadpisuje procent ogólny).
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <div className="text-sm font-medium">Procent (%)</div>
          <Input
            className="mt-1 w-32"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="np. 40"
          />
        </div>
        <EffectiveFromSelect value={effective} onChange={setEffective} />
        <Button onClick={save} disabled={saving || percent === undefined}>
          {saving ? "Zapisywanie..." : "Zapisz procent"}
        </Button>
        {percent !== undefined ? (
          <div className="text-sm text-slate-500">
            Aktualnie:{" "}
            <span className="font-medium text-slate-800 dark:text-slate-200">{percent}%</span>
          </div>
        ) : null}
      </div>
    </Card>
  );
}
