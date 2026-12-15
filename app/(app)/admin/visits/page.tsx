"use client";

import useSWR from "swr";
import { InvoiceRequestBadge } from "@/components/invoice-request-badge";
import * as React from "react";
import { freeVisitLabel } from "@/lib/free-visit";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatPLNFromGrosze } from "@/lib/money";
import { useAskInitiator, useConfirm } from "@/components/confirm-provider";
import { RoomField } from "@/components/room-select";
import { sendBooking } from "@/lib/booking-request";
import { AdminBookAppointmentDialog } from "@/components/admin-book-appointment-dialog";
import {
  ApprovalBadge,
  DeleteAppointmentDialog,
  RejectReasonDialog,
} from "@/components/appointment-approval";
import { toast } from "sonner";
import {
  AppointmentCalendar,
  startOfGrid,
} from "@/components/appointment-calendar";
import { appointmentStatusLabel } from "@/lib/appointment-status";

const fetcher = (url: string) => fetch(url).then((r) => r.json());

function toDateInput(d: Date) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

const ALL_SPECIALISTS = "__ALL__";

type AdminVisitsPageProps = {
  // W Next.js 16 searchParams to Promise — strona kliencka odczytuje je przez React.use().
  searchParams: Promise<{
    view?: string | string[];
    // Z panelu operacyjnego: lista jednego dnia, tylko wizyty, które dopiero będą.
    day?: string | string[];
    upcoming?: string | string[];
  }>;
};

export default function AdminVisitsPage({
  searchParams,
}: AdminVisitsPageProps) {
  const router = useRouter();
  const { view: viewParam, day: dayParam, upcoming: upcomingParam } = React.use(searchParams);
  const requestedDay = typeof dayParam === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dayParam) ? dayParam : null;
  const upcomingOnly = upcomingParam === "1";
  const requestedView = Array.isArray(viewParam) ? viewParam[0] : viewParam;
  // Domyślnym widokiem po wejściu w "Wizyty" (admin i recepcja) jest kalendarz.
  // Lista i usunięte wizyty pozostają dostępne po jawnym wybraniu (?view=list / ?view=deleted).
  const normalizedRequestedView =
    requestedView === "list" || requestedView === "deleted"
      ? requestedView
      : "calendar";
  const [view, setView] = React.useState<"list" | "calendar" | "deleted">(
    normalizedRequestedView,
  );
  const [anchor, setAnchor] = React.useState(() => new Date());

  React.useEffect(() => {
    setView(
      requestedView === "list" || requestedView === "deleted"
        ? requestedView
        : "calendar",
    );
  }, [requestedView]);

  const changeView = React.useCallback(
    (nextView: "list" | "calendar" | "deleted") => {
      setView(nextView);
      router.replace(`/admin/visits?view=${nextView}`, { scroll: false });
    },
    [router],
  );

  const today = React.useMemo(() => new Date(), []);
  const fromDefault = React.useMemo(
    () => new Date(today.getFullYear(), today.getMonth(), 1),
    [today],
  );
  const toDefault = React.useMemo(
    () => new Date(today.getFullYear(), today.getMonth() + 1, 0),
    [today],
  );

  const [from, setFrom] = React.useState(requestedDay ?? toDateInput(fromDefault));
  const [to, setTo] = React.useState(requestedDay ?? toDateInput(toDefault));
  const [search, setSearch] = React.useState("");
  const [specialistFilter, setSpecialistFilter] =
    React.useState<string>(ALL_SPECIALISTS);
  // Filtr usług — wielokrotny wybór. Pusty zbiór oznacza "Wszystkie usługi".
  const [serviceFilter, setServiceFilter] = React.useState<Set<string>>(
    new Set(),
  );
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [defaultDate, setDefaultDate] = React.useState<Date | null>(null);
  const [defaultSpecialistId, setDefaultSpecialistId] =
    React.useState<string>();
  const [slotChoice, setSlotChoice] = React.useState<{
    date: Date;
    specialistId?: string;
  } | null>(null);
  const [decidingId, setDecidingId] = React.useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = React.useState<any | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<any | null>(null);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const [reservationOpen, setReservationOpen] = React.useState(false);
  const [reservationSpecialistId, setReservationSpecialistId] =
    React.useState("");
  const [reservationDate, setReservationDate] = React.useState(
    toDateInput(new Date()),
  );
  const [reservationStart, setReservationStart] = React.useState("09:00");
  const [reservationEnd, setReservationEnd] = React.useState("09:30");
  const [reservationNote, setReservationNote] = React.useState("");
  const [savingReservation, setSavingReservation] = React.useState(false);
  const confirm = useConfirm();
  const askInitiator = useAskInitiator();
  // undefined = gabinet z grafiku, null = bez gabinetu.
  const [reservationRoomId, setReservationRoomId] = React.useState<string | null | undefined>(undefined);

  // Zakres danych dla widoku kalendarza (siatka 6 tygodni)
  const calendarRange = React.useMemo(() => {
    const start = startOfGrid(anchor);
    const end = new Date(start);
    end.setDate(end.getDate() + 42);
    return { from: start, to: end };
  }, [anchor]);

  // Liczba płatności online czekających na potwierdzenie (plakietka przy „Płatności online”).
  const { data: paymentsData } = useSWR("/api/admin/payment-requests", (url: string) => fetch(url, { cache: "no-store" }).then((r) => r.json()));
  const pendingPayments: number = (paymentsData?.requests ?? []).filter((r: { status: string }) => r.status === "CLAIMED").length;
  const { data, mutate, isLoading } = useSWR(
    view === "deleted"
      ? "/api/admin/appointments?deleted=only"
      : view === "calendar"
        ? `/api/admin/appointments?from=${calendarRange.from.toISOString()}&to=${calendarRange.to.toISOString()}`
        : `/api/admin/appointments?from=${from}&to=${to}`,
    fetcher,
  );

  const appointments = data?.appointments ?? [];
  const specialists = data?.specialists ?? [];
  const bookingSpecialists = data?.bookingSpecialists ?? specialists;
  const services = data?.services ?? [];

  // Filtr po specjaliście — wspólny dla listy i kalendarza
  const bySpecialist = React.useMemo(() => {
    if (specialistFilter === ALL_SPECIALISTS) return appointments;
    return appointments.filter(
      (a: any) => a.specialist?.id === specialistFilter,
    );
  }, [appointments, specialistFilter]);

  // Filtr po usługach — wielokrotny wybór, wspólny dla listy i kalendarza
  const byService = React.useMemo(() => {
    if (serviceFilter.size === 0) return bySpecialist;
    return bySpecialist.filter(
      (a: any) => a.service?.id && serviceFilter.has(a.service.id),
    );
  }, [bySpecialist, serviceFilter]);

  function toggleServiceFilter(id: string) {
    setServiceFilter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    const base =
      upcomingOnly && view === "list"
        ? byService.filter((a: any) => !a.isReservation && a.status === "SCHEDULED" && new Date(a.endsAt).getTime() > Date.now())
        : byService;
    if (!q) return base;
    return base.filter((a: any) => {
      const serviceName = (
        a.customServiceName ||
        a.service?.name ||
        ""
      ).toLowerCase();
      return (
        a.patient?.name?.toLowerCase().includes(q) ||
        a.specialist?.name?.toLowerCase().includes(q) ||
        serviceName.includes(q) ||
        a.deletionReason?.toLowerCase().includes(q) ||
        a.deletedBy?.name?.toLowerCase().includes(q)
      );
    });
  }, [byService, search, upcomingOnly, view]);

  function toggleAll() {
    if (selected.size === filtered.length) return setSelected(new Set());
    setSelected(new Set(filtered.map((a: any) => a.id)));
  }
  function toggleOne(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function decide(
    id: string,
    action: "APPROVE" | "REJECT",
    reason?: string,
  ) {
    setDecidingId(id);
    try {
      const res = await fetch(`/api/admin/appointments/${id}/approve`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, reason }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out?.ok) {
        toast.error(out?.message || "Nie udało się zapisać decyzji");
        return false;
      }
      toast.success(
        action === "APPROVE" ? "Wizyta zaakceptowana" : "Wizyta odrzucona",
      );
      mutate();
      return true;
    } finally {
      setDecidingId(null);
    }
  }

  async function confirmReject(reason: string) {
    if (!rejectTarget) return;
    const ok = await decide(rejectTarget.id, "REJECT", reason);
    if (ok) setRejectTarget(null);
  }

  async function confirmDelete(reason: string) {
    if (!deleteTarget) return;
    setDeletingId(deleteTarget.id);
    try {
      const res = await fetch(`/api/admin/appointments/${deleteTarget.id}`, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          deleteTarget.isReservation ? {} : { reason },
        ),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out?.ok) {
        toast.error(
          out?.message ||
            (deleteTarget.isReservation
              ? "Nie udało się usunąć rezerwacji czasu"
              : "Nie udało się usunąć wizyty"),
        );
        return;
      }
      const wasReservation = Boolean(deleteTarget.isReservation);
      setDeleteTarget(null);
      toast.success(
        wasReservation
          ? "Rezerwacja czasu została usunięta"
          : "Wizyta została przeniesiona do usuniętych",
      );
      mutate();
    } finally {
      setDeletingId(null);
    }
  }

  async function cancelAppointment(id: string) {
    const changeInitiator = await askInitiator("cancel");
    if (!changeInitiator) return;
    const res = await fetch(`/api/admin/appointments/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "CANCELED", changeInitiator }),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok || !out?.ok) return;
    mutate();
  }

  function openAdd(date?: Date, specialistId?: string) {
    setDefaultDate(date ?? null);
    setDefaultSpecialistId(specialistId);
    setDialogOpen(true);
  }

  function openSlotChoice(date?: Date, specialistId?: string) {
    setSlotChoice({
      date: date ?? anchor,
      specialistId,
    });
  }

  function openReservation(date?: Date, specialistId?: string) {
    const value = date ?? anchor;
    setReservationDate(toDateInput(value));
    setReservationStart(
      `${String(value.getHours() || 9).padStart(2, "0")}:${String(value.getMinutes()).padStart(2, "0")}`,
    );
    const startForEnd = new Date(value);
    startForEnd.setHours(value.getHours() || 9, value.getMinutes(), 0, 0);
    const end = new Date(+startForEnd + 30 * 60_000);
    setReservationEnd(
      `${String(end.getHours()).padStart(2, "0")}:${String(end.getMinutes()).padStart(2, "0")}`,
    );
    setReservationSpecialistId(
      specialistId ??
        (specialistFilter !== ALL_SPECIALISTS
          ? specialistFilter
          : (specialists[0]?.id ?? "")),
    );
    setReservationRoomId(undefined);
    setReservationOpen(true);
  }

  async function createTimeReservation() {
    const specialist = bookingSpecialists.find(
      (item: any) => item.id === reservationSpecialistId,
    );
    if (!specialist) return toast.error("Wybierz specjalistę.");
    const startsAt = new Date(`${reservationDate}T${reservationStart}:00`);
    const endsAt = new Date(`${reservationDate}T${reservationEnd}:00`);
    const durationMin = Math.round((+endsAt - +startsAt) / 60_000);
    if (durationMin < 5)
      return toast.error("Godzina zakończenia musi być późniejsza.");
    setSavingReservation(true);
    try {
      const { res: response, out: result, cancelled } = await sendBooking(confirm, "/api/admin/appointments", "POST", {
        reservation: true,
        specialistId: specialist.id,
        locationId: specialist.locationId,
        startsAt: startsAt.toISOString(),
        durationMin,
        note: reservationNote,
        roomId: reservationRoomId,
      });
      if (cancelled) return;
      if (!response.ok || !result?.ok) {
        toast.error(result?.message || "Nie udało się zarezerwować czasu.");
        return;
      }
      setReservationOpen(false);
      setReservationNote("");
      await mutate();
      toast.success("Czas został zarezerwowany.");
    } finally {
      setSavingReservation(false);
    }
  }

  async function moveAppointment(
    appointment: any,
    startsAt: Date,
    endsAt: Date,
    specialistId?: string,
  ) {
    let changeInitiator: "PATIENT" | "CLINIC" | undefined;
    if (appointment.status === "SCHEDULED" && new Date(appointment.startsAt).getTime() !== startsAt.getTime()) {
      const picked = await askInitiator("reschedule");
      if (!picked) {
        await mutate();
        return;
      }
      changeInitiator = picked;
    }
    const previous = appointments;
    mutate(
      {
        ...data,
        appointments: appointments.map((item: any) =>
          item.id === appointment.id
            ? {
                ...item,
                startsAt: startsAt.toISOString(),
                endsAt: endsAt.toISOString(),
                specialist:
                  specialists.find(
                    (specialist: any) => specialist.id === specialistId,
                  ) ?? item.specialist,
              }
            : item,
        ),
      },
      false,
    );
    const { res: response, out: result, cancelled } = await sendBooking(confirm, `/api/admin/appointments/${appointment.id}`, "PATCH", {
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      specialistId,
      ...(changeInitiator ? { changeInitiator } : {}),
    });
    if (cancelled) {
      mutate({ ...data, appointments: previous }, false);
      return;
    }
    if (!response.ok || !result?.ok) {
      mutate({ ...data, appointments: previous }, false);
      toast.error(result?.message || "Nie udało się przesunąć wizyty.");
      return;
    }
    await mutate();
    toast.success("Termin wizyty został zmieniony.");
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold">Wizyty</h1>
          <Link
            href="/admin/payments"
            className="inline-flex items-center rounded-xl border border-zinc-200 px-3 py-1.5 text-sm font-medium text-zinc-600 transition hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
          >
            Płatności online
            {pendingPayments > 0 ? (
              <span className="ml-2 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-600 px-1 text-[11px] font-bold text-white">
                {pendingPayments}
              </span>
            ) : null}
          </Link>
        </div>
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
          <button
            type="button"
            onClick={() => changeView("deleted")}
            className={
              "rounded-lg px-4 py-1.5 font-medium transition " +
              (view === "deleted"
                ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900"
                : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white")
            }
          >
            Usunięte wizyty
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="w-56">
          <Select value={specialistFilter} onValueChange={setSpecialistFilter}>
            <SelectTrigger>
              <SelectValue placeholder="Specjalista" />
            </SelectTrigger>
            <SelectContent className="admin-visits-specialist-menu">
              <SelectItem value={ALL_SPECIALISTS}>
                Wszyscy specjaliści
              </SelectItem>
              {specialists.map((s: any) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="inline-flex h-10 w-56 items-center justify-between rounded-xl border border-zinc-200 bg-white px-3 text-sm shadow-sm transition hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950 dark:hover:bg-zinc-900"
            >
              <span className="truncate">
                {serviceFilter.size === 0
                  ? "Wszystkie usługi"
                  : `Usługi: ${serviceFilter.size}`}
              </span>
              <span className="ml-2 text-zinc-400">▾</span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="admin-visits-specialist-menu max-h-80 w-[420px] max-w-[90vw] overflow-y-auto"
          >
            <DropdownMenuItem
              onSelect={(e) => {
                e.preventDefault();
                setServiceFilter(new Set());
              }}
              className="flex cursor-pointer items-center gap-2 font-medium"
            >
              <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-emerald-600">
                {serviceFilter.size === 0 ? "✓" : ""}
              </span>
              <span className="min-w-0 flex-1 truncate">Wszystkie usługi</span>
            </DropdownMenuItem>
            {services.map((s: any) => (
              <DropdownMenuItem
                key={s.id}
                onSelect={(e) => {
                  // Nie zamykaj menu — pozwala zaznaczyć kilka usług naraz
                  e.preventDefault();
                  toggleServiceFilter(s.id);
                }}
                className="flex cursor-pointer items-center gap-2"
              >
                <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border border-zinc-300 text-[10px] leading-none text-white dark:border-zinc-700">
                  <span
                    className={
                      serviceFilter.has(s.id)
                        ? "flex h-full w-full items-center justify-center rounded-[3px] bg-emerald-600"
                        : ""
                    }
                  >
                    {serviceFilter.has(s.id) ? "✓" : ""}
                  </span>
                </span>
                <span className="min-w-0 flex-1 truncate" title={s.name}>
                  {s.name}
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        {view !== "calendar" ? (
          <>
            <div className="relative min-w-[220px] flex-1">
              <Input
                placeholder="Wyszukaj rezerwacje"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            {view === "list" ? (
              <div className="flex items-center gap-2">
                <Input
                  type="date"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                  className="w-40"
                />
                <span className="text-zinc-400">–</span>
                <Input
                  type="date"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  className="w-40"
                />
              </div>
            ) : null}
          </>
        ) : (
          <div className="flex-1" />
        )}
        {upcomingOnly && view === "list" ? (
          <Button variant="outline" onClick={() => router.replace("/admin/visits?view=list", { scroll: false })}>
            Tylko nadchodzące ✕
          </Button>
        ) : null}
        {view !== "deleted" ? (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => openReservation()}>
              Zarezerwuj czas
            </Button>
            <Button onClick={() => openAdd()}>Dodaj wizytę</Button>
          </div>
        ) : null}
      </div>

      {view === "calendar" ? (
        <AppointmentCalendar
          anchor={anchor}
          onAnchorChange={setAnchor}
          appointments={byService}
          specialists={
            specialistFilter === ALL_SPECIALISTS
              ? specialists
              : specialists.filter(
                  (specialist: any) => specialist.id === specialistFilter,
                )
          }
          isLoading={isLoading}
          onAdd={openSlotChoice}
          showAddButton={false}
          onOpenAppointment={(id) => router.push(`/admin/appointments/${id}`)}
          onDeleteAppointment={setDeleteTarget}
          onMoveAppointment={moveAppointment}
          showSpecialist={specialistFilter === ALL_SPECIALISTS}
        />
      ) : view === "deleted" ? (
        <div className="overflow-hidden rounded-2xl border bg-white shadow-sm dark:bg-zinc-950">
          <div className="border-b px-4 py-3 text-sm text-zinc-500">
            W tym miejscu przechowywane są wizyty usunięte przez administratora
            lub recepcję. Dane wizyty pozostają zachowane w systemie.
          </div>
          <div className="overflow-auto">
            <table className="w-full text-sm">
              <thead className="border-b text-left text-xs uppercase text-zinc-500">
                <tr>
                  <th className="p-3">Data wizyty</th>
                  <th className="p-3">Czas</th>
                  <th className="p-3">Klient</th>
                  <th className="p-3">Specjalista</th>
                  <th className="p-3">Usługa</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Data usunięcia</th>
                  <th className="p-3">Usunięta przez</th>
                  <th className="min-w-64 p-3">Powód usunięcia</th>
                </tr>
              </thead>
              <tbody>
                {!isLoading && filtered.length === 0 ? (
                  <tr>
                    <td className="p-6 text-center text-zinc-500" colSpan={9}>
                      Brak usuniętych wizyt.
                    </td>
                  </tr>
                ) : null}
                {filtered.map((a: any) => (
                  <tr
                    key={a.id}
                    className="border-t bg-zinc-50/70 dark:bg-white/[0.03]"
                  >
                    <td className="p-3">
                      {new Date(a.startsAt).toLocaleDateString("pl-PL")}
                    </td>
                    <td className="p-3">
                      {new Date(a.startsAt).toLocaleTimeString("pl-PL", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>
                    <td className="p-3 font-medium">
                      {a.patient?.name ?? "—"}
                      <InvoiceRequestBadge requested={a.invoiceRequested} />
                    </td>
                    <td className="p-3">{a.specialist?.name ?? "—"}</td>
                    <td className="p-3">
                      {a.customServiceName || a.service?.name || "—"}
                    </td>
                    <td className="p-3">{appointmentStatusLabel(a.status)}</td>
                    <td className="p-3">
                      {a.deletedAt
                        ? new Date(a.deletedAt).toLocaleString("pl-PL")
                        : "—"}
                    </td>
                    <td className="p-3">
                      {a.deletedBy?.name || a.deletedBy?.login || "—"}
                    </td>
                    <td className="whitespace-pre-wrap p-3 text-zinc-700 dark:text-zinc-200">
                      {a.deletionReason || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border bg-white shadow-sm dark:bg-zinc-950">
          <div className="overflow-auto">
            <table className="w-full text-sm">
              <thead className="border-b text-left text-xs uppercase text-zinc-500">
                <tr>
                  <th className="w-10 p-3">
                    <input
                      type="checkbox"
                      checked={
                        filtered.length > 0 && selected.size === filtered.length
                      }
                      onChange={toggleAll}
                    />
                  </th>
                  <th className="p-3">ID</th>
                  <th className="p-3">Data</th>
                  <th className="p-3">Czas</th>
                  <th className="p-3">Klient</th>
                  <th className="p-3">Specjalista</th>
                  <th className="p-3">Usługa</th>
                  <th className="p-3">Typ</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Akceptacja</th>
                  <th className="p-3">Cena</th>
                  <th className="w-10 p-3"></th>
                </tr>
              </thead>
              <tbody>
                {!isLoading && filtered.length === 0 && (
                  <tr>
                    <td className="p-6 text-center text-zinc-500" colSpan={12}>
                      Brak rezerwacji w wybranym zakresie.
                    </td>
                  </tr>
                )}
                {filtered.map((a: any, index: number) => {
                  const isHistorical =
                    toDateInput(new Date(a.startsAt)) < toDateInput(today);
                  return (
                    <tr
                      key={a.id}
                      className={
                        "border-t " +
                        (isHistorical
                          ? "bg-zinc-50 hover:bg-zinc-100 dark:bg-white/[0.03] dark:hover:bg-white/[0.06]"
                          : "hover:bg-zinc-50 dark:hover:bg-zinc-900/40")
                      }
                    >
                      <td className="p-3">
                        <input
                          type="checkbox"
                          checked={selected.has(a.id)}
                          onChange={() => toggleOne(a.id)}
                        />
                      </td>
                      <td className="p-3 text-zinc-500">
                        {filtered.length - index}
                      </td>
                      <td className="p-3">
                        {new Date(a.startsAt).toLocaleDateString("pl-PL")}
                      </td>
                      <td className="p-3">
                        {new Date(a.startsAt).toLocaleTimeString("pl-PL", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </td>
                      <td className="p-3 font-medium">
                        {a.patient?.id ? (
                          <Link
                            href={`/admin/patients/${a.patient.id}`}
                            className="underline-offset-2 hover:text-emerald-700 hover:underline dark:hover:text-emerald-300"
                          >
                            {a.patient.name}
                          </Link>
                        ) : (
                          a.patient?.name
                        )}
                        <InvoiceRequestBadge requested={a.invoiceRequested} />
                      </td>
                      <td className="p-3">
                        {a.specialist?.id ? (
                          <Link
                            href={`/admin/specialists/${a.specialist.id}`}
                            className="underline-offset-2 hover:text-emerald-700 hover:underline dark:hover:text-emerald-300"
                          >
                            {a.specialist.name}
                          </Link>
                        ) : (
                          a.specialist?.name
                        )}
                      </td>
                      <td className="p-3">
                        {!a.customServiceName && a.service?.id ? (
                          <Link
                            href={`/admin/services/${encodeURIComponent(a.service.id)}`}
                            className="underline-offset-2 hover:text-emerald-700 hover:underline dark:hover:text-emerald-300"
                          >
                            {a.service.name}
                          </Link>
                        ) : (
                          a.customServiceName || a.service?.name
                        )}
                      </td>
                      <td className="p-3 text-zinc-500">
                        Pojedyncza rezerwacja
                      </td>
                      <td className="p-3">
                        {appointmentStatusLabel(a.status)}
                      </td>
                      <td className="p-3">
                        {a.status === "COMPLETED" ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <ApprovalBadge
                              status={a.approvalStatus}
                              reason={a.rejectionReason}
                            />
                            {a.approvalStatus === "PENDING" ? (
                              <div className="flex items-center gap-1">
                                <Button
                                  size="sm"
                                  onClick={() => decide(a.id, "APPROVE")}
                                  disabled={decidingId === a.id}
                                >
                                  {decidingId === a.id ? "…" : "✓ Zaakceptuj"}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="border-red-300 text-red-600 hover:bg-red-50 dark:border-red-500/40 dark:hover:bg-red-500/10"
                                  onClick={() => setRejectTarget(a)}
                                  disabled={decidingId === a.id}
                                >
                                  ✕ Odrzuć
                                </Button>
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                        {a.status === "COMPLETED" &&
                        a.approvalStatus === "REJECTED" &&
                        a.rejectionReason ? (
                          <div className="mt-1 max-w-56 text-xs text-zinc-500">
                            Powód: {a.rejectionReason}
                          </div>
                        ) : null}
                      </td>
                      <td className="p-3">
                        {freeVisitLabel(a) ?? formatPLNFromGrosze(a.priceFinal ?? a.priceEstimate)}
                      </td>
                      <td className="p-3 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button className="rounded-lg px-2 py-1 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800">
                              •••
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem asChild>
                              <Link href={`/admin/appointments/${a.id}`}>
                                Szczegóły
                              </Link>
                            </DropdownMenuItem>
                            {a.status === "SCHEDULED" && (
                              <DropdownMenuItem
                                onSelect={() => cancelAppointment(a.id)}
                              >
                                Anuluj wizytę
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem
                              className="text-red-600 focus:text-red-600 dark:text-red-400 dark:focus:text-red-300"
                              onSelect={() => setDeleteTarget(a)}
                            >
                              Usuń wizytę
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <RejectReasonDialog
        open={rejectTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRejectTarget(null);
        }}
        onConfirm={confirmReject}
        saving={decidingId !== null}
        contextLabel={
          rejectTarget
            ? `${new Date(rejectTarget.startsAt).toLocaleString("pl-PL", {
                day: "2-digit",
                month: "2-digit",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })} • ${rejectTarget.patient?.name ?? ""} • ${
                rejectTarget.customServiceName ||
                rejectTarget.service?.name ||
                ""
              }`
            : null
        }
      />

      {deleteTarget?.isReservation ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !deletingId) setDeleteTarget(null);
          }}
        >
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Usuń rezerwację czasu</DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <p className="text-sm text-zinc-600 dark:text-zinc-300">
                {new Date(deleteTarget.startsAt).toLocaleString("pl-PL", {
                  day: "2-digit",
                  month: "2-digit",
                  year: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
                {deleteTarget.specialist?.name
                  ? ` • ${deleteTarget.specialist.name}`
                  : ""}
              </p>
              <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                Czy na pewno chcesz usunąć tę rezerwację czasu? Zniknie ona
                trwale i nie trafi do zakładki „Usunięte wizyty”.
              </div>
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setDeleteTarget(null)}
                disabled={deletingId !== null}
              >
                Anuluj
              </Button>
              <Button
                variant="outline"
                className="border-red-300 text-red-600 hover:bg-red-50 dark:border-red-500/40 dark:hover:bg-red-500/10"
                onClick={() => confirmDelete("")}
                disabled={deletingId !== null}
              >
                {deletingId ? "Usuwanie…" : "Tak, usuń rezerwację"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : (
        <DeleteAppointmentDialog
          open={deleteTarget !== null}
          onOpenChange={(open) => {
            if (!open && !deletingId) setDeleteTarget(null);
          }}
          onConfirm={confirmDelete}
          saving={deletingId !== null}
          contextLabel={
            deleteTarget
              ? `${new Date(deleteTarget.startsAt).toLocaleString("pl-PL", {
                  day: "2-digit",
                  month: "2-digit",
                  year: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })} • ${deleteTarget.patient?.name ?? ""} • ${
                  deleteTarget.customServiceName ||
                  deleteTarget.service?.name ||
                  ""
                }`
              : null
          }
        />
      )}

      <AdminBookAppointmentDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        specialists={bookingSpecialists}
        services={services}
        defaultDate={defaultDate}
        defaultSpecialistId={defaultSpecialistId}
        onCreated={() => mutate()}
      />

      <Dialog
        open={slotChoice !== null}
        onOpenChange={(open) => {
          if (!open) setSlotChoice(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Co chcesz dodać?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Wybierz wizytę z danymi klienta albo zarezerwuj sam czas w
            kalendarzu.
          </p>
          <div className="grid gap-3 py-2 sm:grid-cols-2">
            <Button
              type="button"
              className="h-auto min-h-20 flex-col gap-1 py-4"
              onClick={() => {
                if (!slotChoice) return;
                const choice = slotChoice;
                setSlotChoice(null);
                openAdd(choice.date, choice.specialistId);
              }}
            >
              <span className="text-base">Dodaj wizytę</span>
              <span className="text-xs font-normal opacity-75">
                Klient i zabieg
              </span>
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-auto min-h-20 flex-col gap-1 py-4"
              onClick={() => {
                if (!slotChoice) return;
                const choice = slotChoice;
                setSlotChoice(null);
                openReservation(choice.date, choice.specialistId);
              }}
            >
              <span className="text-base">Rezerwacja czasu</span>
              <span className="text-xs font-normal text-zinc-500 dark:text-zinc-400">
                Bez klienta i zabiegu
              </span>
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={reservationOpen} onOpenChange={setReservationOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Zarezerwuj czas</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <div className="space-y-2">
              <Label>Specjalista</Label>
              <Select
                value={reservationSpecialistId}
                onValueChange={setReservationSpecialistId}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Wybierz specjalistę" />
                </SelectTrigger>
                <SelectContent>
                  {bookingSpecialists.map((specialist: any) => (
                    <SelectItem key={specialist.id} value={specialist.id}>
                      {specialist.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-2">
                <Label>Data</Label>
                <Input
                  type="date"
                  value={reservationDate}
                  onChange={(event) => setReservationDate(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>Od</Label>
                <Input
                  type="time"
                  step={300}
                  value={reservationStart}
                  onChange={(event) => setReservationStart(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>Do</Label>
                <Input
                  type="time"
                  step={300}
                  value={reservationEnd}
                  onChange={(event) => setReservationEnd(event.target.value)}
                />
              </div>
            </div>
            <RoomField
              locationId={bookingSpecialists.find((item: any) => item.id === reservationSpecialistId)?.locationId ?? ""}
              specialistId={reservationSpecialistId}
              startsAt={`${reservationDate}T${reservationStart}:00`}
              durationMin={Math.round(
                (+new Date(`${reservationDate}T${reservationEnd}:00`) - +new Date(`${reservationDate}T${reservationStart}:00`)) / 60_000,
              )}
              value={reservationRoomId}
              onChange={setReservationRoomId}
            />
            <div className="space-y-2">
              <Label>Notatka (opcjonalnie)</Label>
              <Input
                value={reservationNote}
                onChange={(event) => setReservationNote(event.target.value)}
                placeholder="np. przerwa, szkolenie, rezerwacja prywatna"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReservationOpen(false)}>
              Anuluj
            </Button>
            <Button
              onClick={createTimeReservation}
              disabled={savingReservation}
            >
              {savingReservation ? "Zapisywanie..." : "Zarezerwuj"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <style jsx global>{`
        .admin-visits-specialist-menu.admin-visits-specialist-menu {
          background-color: rgb(255 255 255) !important;
          box-shadow: 0 18px 45px rgb(15 23 42 / 0.2) !important;
        }

        .dark .admin-visits-specialist-menu.admin-visits-specialist-menu {
          border-color: rgb(var(--app-dark-border) / 0.3) !important;
          background-color: rgb(var(--app-dark-surface)) !important;
          box-shadow: 0 18px 45px rgb(0 0 0 / 0.55) !important;
        }
      `}</style>
    </div>
  );
}
