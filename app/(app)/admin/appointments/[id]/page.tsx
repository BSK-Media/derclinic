"use client";

import { SuggestedLotHint } from "@/components/suggested-lot-hint";
import { NoteHistory } from "@/components/note-history";
import { useAskInitiator, useConfirm } from "@/components/confirm-provider";
import useSWR from "swr";
import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatPLNFromGrosze, parsePLNToGrosze } from "@/lib/money";
import { FREE_REASONS, FREE_REASON_LABELS, freeVisitLabel } from "@/lib/free-visit";
import { appointmentStatusLabel, effectiveAppointmentStatus } from "@/lib/appointment-status";
import { ApprovalBadge, RejectReasonDialog } from "@/components/appointment-approval";
import { AppointmentPhotos } from "@/components/appointment-photos";
import { DayVisitsPayment } from "@/components/day-visits-payment";
import { CashChange } from "@/components/cash-change";
import { AppointmentSpecialistSelect } from "@/components/appointment-specialist-select";
import { AppointmentRoomSelect } from "@/components/appointment-room-select";
import { sendBooking } from "@/lib/booking-request";
import { AppointmentConsentCard } from "@/components/appointment-consent-card";
import { AppointmentPaymentRequestCard } from "@/components/appointment-payment-request-card";
import { ConsumptionReviewDialog } from "@/components/consumption-review-dialog";

const fetcher = (url: string) => fetch(url).then((r) => r.json());

const UNIT_LABELS: Record<string, string> = {
  UNIT: "szt.",
  ML: "ml",
  MG: "mg",
  G: "g",
  AMPULE: "ampułka",
  BOTOX_UNIT: "jedn. botox",
};

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  CASH: "Gotówka",
  CARD: "Karta",
  VOUCHER: "Voucher",
  ONLINE: "Online (przy rezerwacji)",
  BLIK: "BLIK na telefon",
  TRANSFER: "Przelew",
  PACKAGE: "Pakiet",
};

export default function AdminAppointmentDetail() {
  const confirm = useConfirm();
  const askInitiator = useAskInitiator();
  const params = useParams<{ id: string }>();
  const id = params.id;

  const { data, mutate, isLoading } = useSWR(`/api/admin/appointments/${id}`, fetcher);
  const appt = data?.appointment;

  const [clock, setClock] = useState(() => new Date());
  const [status, setStatus] = useState<string>("SCHEDULED");
  const [serviceId, setServiceId] = useState<string>("");
  const [priceFinal, setPriceFinal] = useState<string>("");
  const [priceEstimate, setPriceEstimate] = useState<string>("");
  const [isFree, setIsFree] = useState(false);
  const [freeReason, setFreeReason] = useState<string>("FAMILY");
  const [freeNote, setFreeNote] = useState("");
  const [note, setNote] = useState<string>("");
  const [noteSaving, setNoteSaving] = useState(false);

  const [productId, setProductId] = useState<string>("");
  const [warehouseId, setWarehouseId] = useState<string>("");
  const [qty, setQty] = useState<string>("1");
  const [consumptionEdits, setConsumptionEdits] = useState<Record<string, string>>({});
  const [consumptionSavingId, setConsumptionSavingId] = useState<string | null>(null);

  const [payMethod, setPayMethod] = useState<string>("CARD");
  const [payAmount, setPayAmount] = useState<string>("");
  // Voucher / pakiet wybrany do rozliczenia oraz płatność dzielona (kilka metod naraz).
  const [payVoucherId, setPayVoucherId] = useState<string>("");
  const [payPackageId, setPayPackageId] = useState<string>("");
  const [paySessions, setPaySessions] = useState<string>("1");
  // Vouchery i pakiety odszukane kodem (np. anonimowe, kupione przez kogoś innego).
  const [benefitCode, setBenefitCode] = useState("");
  const [benefitCodeBusy, setBenefitCodeBusy] = useState(false);
  const [codeVouchers, setCodeVouchers] = useState<any[]>([]);
  const [codePackages, setCodePackages] = useState<any[]>([]);
  const [splitRows, setSplitRows] = useState<{ method: string; amount: string }[]>([
    { method: "CASH", amount: "" },
    { method: "CARD", amount: "" },
  ]);
  const [splitSaving, setSplitSaving] = useState(false);
  // Edycja / usuwanie pojedynczej zapisanej płatności
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  const [editingPaymentAmount, setEditingPaymentAmount] = useState<string>("");
  const [paymentBusyId, setPaymentBusyId] = useState<string | null>(null);

  // Okno potwierdzenia zużycia preparatów po zakończonej wizycie.
  const [consumptionReviewOpen, setConsumptionReviewOpen] = useState(false);
  const consumptionReviewDismissed = useRef(false);
  const needsConsumptionReview = Boolean(
    appt &&
      data?.viewerRole !== "SPECIALIST" &&
      // Pytamy dopiero po oznaczeniu „Zakończona” — wcześniej wizyta mogła się nie odbyć.
      appt.status === "COMPLETED" &&
      !appt.consumptionConfirmedAt &&
      (appt.consumptions ?? []).length === 0,
  );
  useEffect(() => {
    if (needsConsumptionReview && !consumptionReviewDismissed.current) setConsumptionReviewOpen(true);
  }, [needsConsumptionReview]);

  const [decidingApproval, setDecidingApproval] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reconciling, setReconciling] = useState(false);

  async function reconcileLoyalty() {
    setReconciling(true);
    try {
      const res = await fetch(`/api/admin/appointments/${id}/reconcile-loyalty`, {
        method: "POST",
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out?.ok) return toast.error(out?.message || "Nie udało się przeliczyć punktów");
      toast.success(
        out.pointsAdded > 0
          ? `Doliczono ${out.pointsAdded} brakujących punktów lojalnościowych`
          : "Punkty są już naliczone poprawnie — nic do doliczenia",
      );
      mutate();
    } finally {
      setReconciling(false);
    }
  }

  async function decideApproval(action: "APPROVE" | "REJECT", reason?: string) {
    setDecidingApproval(true);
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
        action === "APPROVE"
          ? out?.loyaltyPointsAwarded
            ? `Wizyta zaakceptowana — naliczono ${out.loyaltyPointsAwarded} pkt lojalnościowych pacjentowi`
            : "Wizyta zaakceptowana"
          : "Wizyta odrzucona",
      );
      mutate();
      return true;
    } finally {
      setDecidingApproval(false);
    }
  }

  async function confirmReject(reason: string) {
    const ok = await decideApproval("REJECT", reason);
    if (ok) setRejectOpen(false);
  }

  useEffect(() => {
    if (appt?.status) {
      setStatus(
        appt.approvalStatus === "REJECTED"
          ? appt.status
          : (effectiveAppointmentStatus(appt.status, appt.startsAt) ?? appt.status),
      );
    }
  }, [appt?.approvalStatus, appt?.startsAt, appt?.status]);

  useEffect(() => {
    if (!appt?.id) return;
    const standardPrice = appt.priceEstimate ?? appt.service?.price ?? null;
    const finalPrice = appt.priceFinal ?? standardPrice;
    setPriceEstimate(standardPrice === null ? "" : String(standardPrice / 100));
    setPriceFinal(finalPrice === null ? "" : String(finalPrice / 100));
    setNote(appt.note ?? "");
  }, [appt?.id, appt?.note, appt?.priceEstimate, appt?.priceFinal, appt?.service?.price]);

  useEffect(() => {
    if (!appt?.id) return;
    setIsFree(Boolean(appt.freeReason));
    setFreeReason(appt.freeReason ?? "FAMILY");
    setFreeNote(appt.freeNote ?? "");
  }, [appt?.id, appt?.freeReason, appt?.freeNote]);

  useEffect(() => {
    if (!appt?.id) return;
    setServiceId(appt.serviceId ?? "");
  }, [appt?.id, appt?.serviceId]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const nextClock = new Date();
      setClock(nextClock);
      setStatus((current) =>
        current === "SCHEDULED" &&
        appt?.approvalStatus !== "REJECTED" &&
        effectiveAppointmentStatus(current, appt?.startsAt, nextClock) === "AWAITING"
          ? "AWAITING"
          : current,
      );
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [appt?.approvalStatus, appt?.startsAt]);

  if (isLoading) return <div className="p-6 text-sm text-zinc-500">Ładowanie…</div>;
  if (!appt) return <div className="p-6 text-sm text-zinc-500">Nie znaleziono.</div>;

  async function save() {
    if (status === "AWAITING") {
      return toast.error("Wybierz status: Zakończona, Odwołana albo Nieobecność pacjenta.");
    }
    let changeInitiator: "PATIENT" | "CLINIC" | undefined;
    if (status === "CANCELED" && appt.status !== "CANCELED") {
      const picked = await askInitiator("cancel");
      if (!picked) return;
      changeInitiator = picked;
    }
    const { res, out, cancelled } = await sendBooking(confirm, `/api/admin/appointments/${id}`, "PATCH", {
      status,
      ...(changeInitiator ? { changeInitiator } : {}),
      priceFinal: isFree ? 0 : priceFinal ? parsePLNToGrosze(priceFinal) : null,
      ...(isFree
        ? { free: { reason: freeReason, note: freeNote.trim() } }
        : appt.freeReason
          ? { free: null }
          : {}),
      priceEstimate: priceEstimate ? parsePLNToGrosze(priceEstimate) : null,
      ...(serviceId && serviceId !== appt.serviceId ? { serviceId } : {}),
    });
    if (cancelled) return;
    if (!res.ok || !out?.ok) return toast.error(out?.message || "Błąd");
    toast.success("Zapisano");
    // Po oznaczeniu wizyty jako zakończonej od razu pytamy o zużycie preparatów.
    if (status === "COMPLETED") consumptionReviewDismissed.current = false;
    await mutate();
  }

  // Notatka wewnętrzna: zapis tylko pola notatki — działa dla każdej wizyty (stara, nowa, trwająca, odwołana…),
  // niezależnie od statusu, akceptacji i płatności, i niczego innego nie zmienia.
  async function saveNote() {
    setNoteSaving(true);
    try {
      const res = await fetch(`/api/admin/appointments/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ note }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out?.ok) return toast.error(out?.message || "Nie udało się zapisać notatki");
      toast.success("Notatka zapisana");
      mutate();
    } finally {
      setNoteSaving(false);
    }
  }

  async function addConsumption() {
    const q = Number(qty.replace(",", "."));
    if (!Number.isFinite(q) || q <= 0) return toast.error("Niepoprawna ilość");
    const res = await fetch(`/api/admin/appointments/${id}/consume`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ productId, warehouseId, quantity: q, kind: "APPOINTMENT" }),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok || !out?.ok) return toast.error(out?.message || "Błąd");
    toast.success("Dodano zużycie");
    setQty("1");
    mutate();
  }

  async function updateConsumption(consumptionId: string) {
    const quantity = Number((consumptionEdits[consumptionId] ?? "").replace(",", "."));
    if (!Number.isFinite(quantity) || quantity <= 0) return toast.error("Niepoprawna ilość");
    setConsumptionSavingId(consumptionId);
    try {
      const res = await fetch(`/api/admin/appointments/${id}/consume`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ consumptionId, quantity }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out?.ok) return toast.error(out?.message || "Błąd");
      toast.success("Zapisano ilość i skorygowano stan magazynu");
      setConsumptionEdits((current) => {
        const next = { ...current };
        delete next[consumptionId];
        return next;
      });
      mutate();
    } finally {
      setConsumptionSavingId(null);
    }
  }

  async function deleteConsumption(consumptionId: string) {
    if (!(await confirm({ message: "Usunąć to zużycie? Ilość wróci na stan magazynu.", destructive: true, confirmLabel: "Usuń" }))) return;
    setConsumptionSavingId(consumptionId);
    try {
      const res = await fetch(
        `/api/admin/appointments/${id}/consume?consumptionId=${encodeURIComponent(consumptionId)}`,
        { method: "DELETE" },
      );
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out?.ok) return toast.error(out?.message || "Błąd");
      toast.success("Usunięto zużycie i zwrócono ilość na magazyn");
      mutate();
    } finally {
      setConsumptionSavingId(null);
    }
  }

  async function reviewAdjustment(consumptionId: string, action: "approve" | "reject") {
    const res = await fetch(`/api/admin/consumption-adjustments/${consumptionId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok || !out?.ok) return toast.error(out?.message || "Błąd");
    toast.success(action === "approve" ? "Zaakceptowano zmianę ilości" : "Odrzucono zmianę ilości");
    mutate();
  }

  async function addPayment() {
    const entered = parsePLNToGrosze(payAmount);
    if (!entered || entered <= 0) return toast.error("Niepoprawna kwota");
    // Gotówka powyżej należności: zapisujemy należność, resztę wydaje kasjer.
    const amount = payMethod === "CASH" ? Math.min(entered, paymentLimitForSelectedMethod) : entered;
    if (amount > paymentLimitForSelectedMethod) {
      return toast.error(
        `Kwota przekracza należność dostępną dla tej metody o ${formatPLNFromGrosze(amount - paymentLimitForSelectedMethod)}.`,
      );
    }
    const res = await fetch(`/api/admin/appointments/${id}/pay`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        method: payMethod,
        amount,
        ...(payMethod === "VOUCHER" ? { voucherId: payVoucherId } : {}),
        ...(payMethod === "PACKAGE" ? { patientPackageId: payPackageId, packageSessions: Math.max(1, Number(paySessions) || 1) } : {}),
      }),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok || !out?.ok) return toast.error(out?.message || "Błąd");
    toast.success(
      entered > amount
        ? `Dodano płatność. Do wydania: ${formatPLNFromGrosze(entered - amount)}`
        : out.replaced
          ? "Zaktualizowano płatność"
          : "Dodano płatność",
    );
    setPayAmount("");
    mutate();
  }

  async function findBenefitByCode() {
    const code = benefitCode.trim();
    if (!code) return;
    setBenefitCodeBusy(true);
    try {
      const res = await fetch(`/api/admin/appointments/${id}/benefit-code?code=${encodeURIComponent(code)}`);
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out?.ok) return toast.error(out?.message || "Nie znaleziono vouchera ani pakietu");
      if (out.kind === "VOUCHER") {
        setCodeVouchers((current) => [...current.filter((v) => v.id !== out.voucher.id), out.voucher]);
        setPayMethod("VOUCHER");
        setPayVoucherId(out.voucher.id);
      } else {
        setCodePackages((current) => [...current.filter((p) => p.id !== out.package.id), out.package]);
        setPayMethod("PACKAGE");
        setPayPackageId(out.package.id);
      }
      setPayAmount("");
      setBenefitCode("");
      toast.success(`Wybrano ${out.kind === "VOUCHER" ? "voucher" : "pakiet"} ${code.toUpperCase()}`);
    } finally {
      setBenefitCodeBusy(false);
    }
  }

  // Płatność dzielona: każdy wiersz (metoda + kwota) zapisujemy jako osobną płatność tej wizyty.
  async function saveSplit() {
    const rows = splitRows
      .map((row) => ({ method: row.method, amount: row.amount.trim() ? parsePLNToGrosze(row.amount) : null }))
      .filter((row): row is { method: string; amount: number } => row.amount !== null && row.amount > 0);
    if (rows.length === 0) return toast.error("Wpisz kwoty w co najmniej jednej metodzie");
    setSplitSaving(true);
    try {
      for (const row of rows) {
        const res = await fetch(`/api/admin/appointments/${id}/pay`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ method: row.method, amount: row.amount }),
        });
        const out = await res.json().catch(() => ({}));
        if (!res.ok || !out?.ok) {
          toast.error(`${PAYMENT_METHOD_LABELS[row.method] ?? row.method}: ${out?.message || "Błąd"}`);
          mutate();
          return;
        }
      }
      toast.success("Zapisano płatność dzieloną");
      setSplitRows((current) => current.map((row) => ({ ...row, amount: "" })));
      mutate();
    } finally {
      setSplitSaving(false);
    }
  }

  function startEditPayment(p: any) {
    setEditingPaymentId(p.id);
    setEditingPaymentAmount((p.amount / 100).toFixed(2).replace(".", ","));
  }

  function cancelEditPayment() {
    setEditingPaymentId(null);
    setEditingPaymentAmount("");
  }

  async function saveEditedPayment(paymentId: string) {
    const amount = parsePLNToGrosze(editingPaymentAmount);
    if (!amount || amount <= 0) return toast.error("Niepoprawna kwota");
    setPaymentBusyId(paymentId);
    try {
      const res = await fetch(`/api/admin/appointments/${id}/payments/${paymentId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ amount }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out?.ok) return toast.error(out?.message || "Nie udało się zmienić kwoty");
      toast.success("Zmieniono kwotę płatności");
      cancelEditPayment();
      mutate();
    } finally {
      setPaymentBusyId(null);
    }
  }

  async function deletePayment(p: any) {
    const label = `${PAYMENT_METHOD_LABELS[p.method] ?? p.method} • ${formatPLNFromGrosze(p.amount)}`;
    if (!(await confirm({ message: `Czy na pewno usunąć płatność: ${label}?`, destructive: true, confirmLabel: "Usuń" }))) return;
    setPaymentBusyId(p.id);
    try {
      const res = await fetch(`/api/admin/appointments/${id}/payments/${p.id}`, {
        method: "DELETE",
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out?.ok) return toast.error(out?.message || "Nie udało się usunąć płatności");
      toast.success("Usunięto płatność");
      if (editingPaymentId === p.id) cancelEditPayment();
      mutate();
    } finally {
      setPaymentBusyId(null);
    }
  }

  const products = data?.products ?? [];
  const warehouses = data?.warehouses ?? [];
  const services = data?.services ?? [];
  const specialistServiceIds: string[] = data?.specialistServiceIds ?? [];
  // Zmiana usługi jest możliwa tylko dla wizyty o statusie Zaplanowana (admin i recepcja)
  const canChangeService = appt.status === "SCHEDULED";
  const availableServices = (() => {
    const allowed = new Set(specialistServiceIds);
    const filteredServices =
      allowed.size > 0 ? services.filter((s: any) => allowed.has(s.id)) : services;
    // Aktualna usługa wizyty zawsze widoczna na liście, nawet jeśli nie jest już przypisana
    if (appt.serviceId && !filteredServices.some((s: any) => s.id === appt.serviceId)) {
      const current = services.find((s: any) => s.id === appt.serviceId);
      if (current) return [current, ...filteredServices];
    }
    return filteredServices;
  })();

  function selectService(nextId: string) {
    setServiceId(nextId);
    const svc = services.find((s: any) => s.id === nextId);
    if (!svc) return;
    const currentStandard = priceEstimate ? parsePLNToGrosze(priceEstimate) : null;
    const currentFinal = priceFinal ? parsePLNToGrosze(priceFinal) : null;
    const nextPriceStr = String(svc.price / 100);
    setPriceEstimate(nextPriceStr);
    // Cenę końcową aktualizujemy tylko, gdy była pusta lub równa dotychczasowej cenie standardowej
    if (currentFinal === null || currentFinal === currentStandard) {
      setPriceFinal(nextPriceStr);
    }
  }

  const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
  const selectedProduct = products.find((product: any) => product.id === productId);
  const canEditStandardPrice = data?.viewerRole === "ADMIN";

  const paymentsSum = (appt.payments ?? []).reduce((a: number, p: any) => a + (p.amount ?? 0), 0);
  const paymentTotal = appt.priceFinal ?? appt.service?.price ?? appt.priceEstimate ?? 0;
  const paymentBalance = paymentTotal - paymentsSum;
  const paymentRemaining = Math.max(0, paymentBalance);
  const paymentOverpaid = Math.max(0, -paymentBalance);
  const withCodeMatches = (listed: any[], found: any[]) => [...listed, ...found.filter((f) => !listed.some((l) => l.id === f.id))];
  const patientVouchers: any[] = withCodeMatches(data?.patientVouchers ?? [], codeVouchers);
  const patientPackages: any[] = withCodeMatches(data?.patientPackages ?? [], codePackages);
  const paymentRefs: Record<string, string> = data?.paymentRefs ?? {};
  const chosenVoucher = patientVouchers.find((v) => v.id === payVoucherId) ?? null;
  const chosenPackage = patientPackages.find((p) => p.id === payPackageId) ?? null;
  // „Ta sama pozycja”: dla vouchera i pakietu konkretny voucher / pakiet, dla pozostałych — metoda.
  const sameKey = (payment: any) =>
    payment.method === payMethod &&
    (payMethod === "VOUCHER" ? payment.voucherId === payVoucherId : payMethod === "PACKAGE" ? payment.patientPackageId === payPackageId : true);
  const selectedMethodAmount = (appt.payments ?? [])
    .filter(sameKey)
    .reduce((sum: number, payment: any) => sum + (payment.amount ?? 0), 0);
  let paymentLimitForSelectedMethod = paymentRemaining + selectedMethodAmount;
  if (payMethod === "VOUCHER") paymentLimitForSelectedMethod = chosenVoucher ? Math.min(paymentLimitForSelectedMethod, chosenVoucher.availableHere) : 0;
  if (payMethod === "PACKAGE" && !chosenPackage) paymentLimitForSelectedMethod = 0;
  const splitTotal = splitRows.reduce((sum, row) => sum + (row.amount.trim() ? Math.max(0, parsePLNToGrosze(row.amount) ?? 0) : 0), 0);
  const splitMethods = new Set(splitRows.map((row) => row.method));
  const splitLimit =
    paymentRemaining +
    (appt.payments ?? [])
      .filter((payment: any) => splitMethods.has(payment.method) && !payment.voucherId && !payment.patientPackageId)
      .reduce((sum: number, payment: any) => sum + (payment.amount ?? 0), 0);
  const enteredPaymentAmount = payAmount.trim() ? parsePLNToGrosze(payAmount) : null;
  // Gotówka: kwota większa od należności to wpłata klienta — zapisujemy należność, a nadwyżkę pokazujemy jako resztę do wydania.
  const cashChangeDue =
    payMethod === "CASH" && enteredPaymentAmount && paymentLimitForSelectedMethod > 0 && enteredPaymentAmount > paymentLimitForSelectedMethod
      ? enteredPaymentAmount - paymentLimitForSelectedMethod
      : 0;
  const balanceAfterEnteredPayment =
    enteredPaymentAmount && enteredPaymentAmount > 0
      ? cashChangeDue > 0
        ? 0
        : paymentLimitForSelectedMethod - enteredPaymentAmount
      : null;
  const benefitCodeField = (
    <div className="flex gap-2">
      <Input
        className="h-9"
        placeholder="lub wpisz kod (V-… / P-…)"
        value={benefitCode}
        onChange={(e) => setBenefitCode(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void findBenefitByCode();
          }
        }}
      />
      <Button type="button" size="sm" variant="outline" className="h-9" onClick={findBenefitByCode} disabled={benefitCodeBusy || !benefitCode.trim()}>
        Szukaj
      </Button>
    </div>
  );
  const appointmentIsAwaiting =
    appt.approvalStatus !== "REJECTED" &&
    effectiveAppointmentStatus(appt.status, appt.startsAt, clock) === "AWAITING";
  const startHasPassed = new Date(appt.startsAt).getTime() <= clock.getTime();
  const enteredStandardPrice = priceEstimate ? parsePLNToGrosze(priceEstimate) : null;
  const enteredFinalPrice = priceFinal ? parsePLNToGrosze(priceFinal) : null;
  const isStandardPrice =
    enteredStandardPrice !== null &&
    enteredFinalPrice !== null &&
    enteredStandardPrice === enteredFinalPrice;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Wizyta — szczegóły</h1>

      <DayVisitsPayment appointmentId={id} onChanged={() => mutate()} />

      <Card className="space-y-2 p-4">
        <div className="text-sm text-zinc-500">
          {new Date(appt.startsAt).toLocaleString("pl-PL")} –{" "}
          {new Date(appt.endsAt).toLocaleTimeString("pl-PL", {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </div>
        <div className="font-medium">
          {appt.patient.name} • {appt.customServiceName || appt.service.name}
        </div>
        <div className="text-sm text-zinc-600 dark:text-zinc-300">
          <AppointmentSpecialistSelect
            key={appt.specialist.id}
            appointmentId={id}
            currentId={appt.specialist.id}
            currentName={appt.specialist.name}
            options={data?.specialistOptions ?? []}
            onChanged={() => mutate()}
          />{" "}
          • Status: {appointmentStatusLabel(appointmentIsAwaiting ? "AWAITING" : appt.status)}
        </div>
        <div className="text-sm text-zinc-600 dark:text-zinc-300">
          <AppointmentRoomSelect
            key={appt.room?.id ?? "none"}
            appointmentId={id}
            currentId={appt.room?.id ?? null}
            currentName={appt.room?.name ?? null}
            options={data?.roomOptions ?? []}
            onChanged={() => mutate()}
          />
        </div>
      </Card>

      <AppointmentPaymentRequestCard appointmentId={id} />

      <AppointmentConsentCard appointmentId={id} />

      {appt.status === "COMPLETED" ? (
        <>
          <Card className="space-y-3 p-4">
            <div className="font-medium">Akceptacja wizyty</div>
            <div className="flex flex-wrap items-center gap-3">
              <ApprovalBadge status={appt.approvalStatus} reason={appt.rejectionReason} />
              {appt.approvalStatus === "PENDING" ? (
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    onClick={() => decideApproval("APPROVE")}
                    disabled={decidingApproval || paymentRemaining > 0}
                    title={
                      paymentRemaining > 0
                        ? `Brakuje ${formatPLNFromGrosze(paymentRemaining)} do pełnej płatności`
                        : undefined
                    }
                  >
                    {decidingApproval ? "…" : "✓ Zaakceptuj"}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="border-red-300 text-red-600 hover:bg-red-50 dark:border-red-500/40 dark:hover:bg-red-500/10"
                    onClick={() => setRejectOpen(true)}
                    disabled={decidingApproval}
                  >
                    ✕ Odrzuć
                  </Button>
                </div>
              ) : null}
              {appt.approvalStatus === "APPROVED" ? (
                <Button size="sm" variant="outline" onClick={reconcileLoyalty} disabled={reconciling}>
                  {reconciling ? "…" : "↻ Przelicz punkty lojalnościowe"}
                </Button>
              ) : null}
            </div>
            {appt.approvalStatus === "APPROVED" ? (
              <div className="text-xs text-zinc-500">
                Jeśli cena wizyty została poprawiona po zaakceptowaniu, użyj przycisku powyżej, żeby
                doliczyć ewentualne brakujące punkty pacjentowi.
              </div>
            ) : null}
            {appt.approvalStatus === "PENDING" ? (
              <div className="text-xs text-zinc-500">
                {paymentRemaining > 0
                  ? `Zaakceptować (i naliczyć punkty lojalnościowe) można dopiero po dodaniu pełnej płatności — brakuje ${formatPLNFromGrosze(paymentRemaining)}.`
                  : "Zakończona wizyta czeka na decyzję recepcji lub administratora. Do statystyk i rozliczeń liczą się tylko wizyty zaakceptowane."}
              </div>
            ) : null}
            {appt.approvalStatus === "REJECTED" && appt.rejectionReason ? (
              <div className="rounded-xl bg-red-50 p-3 text-sm text-red-800 dark:bg-red-500/10 dark:text-red-300">
                Powód odrzucenia: {appt.rejectionReason}
              </div>
            ) : null}
          </Card>

          <RejectReasonDialog
            open={rejectOpen}
            onOpenChange={setRejectOpen}
            onConfirm={confirmReject}
            saving={decidingApproval}
            contextLabel={`${new Date(appt.startsAt).toLocaleString("pl-PL", {
              day: "2-digit",
              month: "2-digit",
              year: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })} • ${appt.patient.name} • ${appt.customServiceName || appt.service.name}`}
          />
        </>
      ) : null}

      <Card className="space-y-4 p-4">
        <div className="font-medium">Status i rozliczenie wizyty</div>
        <div className="grid gap-3 md:grid-cols-4">
          <div className="space-y-2">
            <Label>Status</Label>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger>
                <SelectValue
                  placeholder={appointmentStatusLabel(appt.status, appt.startsAt, clock)}
                />
              </SelectTrigger>
              <SelectContent>
                {appointmentIsAwaiting ? (
                  <SelectItem value="AWAITING" disabled>
                    Oczekujące — wybierz status końcowy
                  </SelectItem>
                ) : !startHasPassed ? (
                  <SelectItem value="SCHEDULED">Zaplanowana</SelectItem>
                ) : null}
                <SelectItem value="COMPLETED">Zakończona</SelectItem>
                <SelectItem value="CANCELED">Odwołana</SelectItem>
                <SelectItem value="NO_SHOW">Nieobecność pacjenta</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {canChangeService ? (
            <div className="space-y-2">
              <Label>Usługa</Label>
              <Select value={serviceId} onValueChange={selectService}>
                <SelectTrigger>
                  <SelectValue
                    placeholder={appt.customServiceName || appt.service?.name || "Wybierz usługę"}
                  />
                </SelectTrigger>
                <SelectContent>
                  {availableServices.map((s: any) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {serviceId && serviceId !== appt.serviceId ? (
                <p className="text-xs text-amber-600 dark:text-amber-400">
                  Zmiana usługi zostanie zapisana po kliknięciu „Zapisz".
                </p>
              ) : (
                <p className="text-xs text-zinc-500">
                  Usługę można zmienić, dopóki wizyta jest zaplanowana.
                </p>
              )}
            </div>
          ) : null}
          <div className="space-y-2">
            <Label>Cena orientacyjna (PLN)</Label>
            <Input
              value={priceEstimate}
              onChange={(e) => setPriceEstimate(e.target.value)}
              disabled={!canEditStandardPrice}
            />
            {!canEditStandardPrice ? (
              <p className="text-xs text-zinc-500">Cena standardowa ustawiona w karcie zabiegu.</p>
            ) : null}
          </div>
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Label>Cena końcowa (PLN)</Label>
              {!isFree && enteredFinalPrice !== null && enteredStandardPrice !== null ? (
                <span
                  className={
                    "rounded-full px-2 py-0.5 text-xs font-medium " +
                    (isStandardPrice
                      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300"
                      : "bg-amber-100 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300")
                  }
                >
                  {isStandardPrice ? "Standardowa cena" : "Niestandardowa cena"}
                </span>
              ) : null}
            </div>
            <Input value={isFree ? "0" : priceFinal} onChange={(e) => setPriceFinal(e.target.value)} disabled={isFree} />
          </div>
          {appt.loyaltyPointsUsed ? (
            <div className="space-y-2 md:col-span-2">
              <Label>Rabat za punkty lojalnościowe</Label>
              <div className="rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-sm text-violet-800 dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-300">
                Klient wykorzystał <strong>{appt.loyaltyPointsUsed} pkt</strong> przy rezerwacji — rabat{" "}
                <strong>{formatPLNFromGrosze(appt.loyaltyDiscountAmount ?? 0)}</strong>. Cena końcowa uwzględnia
                już ten rabat.
              </div>
            </div>
          ) : null}
        </div>
        <div className="space-y-3 rounded-xl border p-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={isFree}
              onChange={(e) => {
                const next = e.target.checked;
                if (next && (appt.payments ?? []).length > 0) {
                  toast.error("Wizyta ma już płatność — usuń ją przed oznaczeniem zabiegu jako nieodpłatnego.");
                  return;
                }
                setIsFree(next);
                // Po odznaczeniu wraca cena standardowa.
                if (!next && appt.freeReason) setPriceFinal(priceEstimate);
              }}
              className="h-4 w-4 rounded border-zinc-300 accent-emerald-600"
            />
            Zabieg nieodpłatny / rozliczony poza systemem
          </label>
          {isFree ? (
            <>
              <div className="flex flex-wrap gap-3">
                <Select value={freeReason} onValueChange={setFreeReason}>
                  <SelectTrigger className="w-44" aria-label="Powód">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {FREE_REASONS.map((reason) => (
                      <SelectItem key={reason} value={reason}>
                        {capitalize(FREE_REASON_LABELS[reason])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  value={freeNote}
                  onChange={(e) => setFreeNote(e.target.value)}
                  maxLength={300}
                  placeholder={freeReason === "OTHER" ? "Opisz powód (wymagane)" : "Opis (opcjonalnie)"}
                  aria-label="Opis powodu"
                  className="min-w-0 flex-1"
                />
              </div>
              <p className="text-xs text-zinc-500">
                Cena 0 zł, bez płatności i bez wynagrodzenia dla specjalisty. Zużycie preparatów zapisuje się normalnie.
              </p>
            </>
          ) : null}
        </div>
        <Button onClick={save} disabled={status === "AWAITING"}>
          Zapisz
        </Button>
        {appt.freeReason ? (
          <div className="text-xs font-medium text-emerald-700 dark:text-emerald-300">{freeVisitLabel(appt)}</div>
        ) : (
          <div className="text-xs text-zinc-500">
            Płatności: {formatPLNFromGrosze(paymentsSum)} • Pozostało do zapłaty:{" "}
            {formatPLNFromGrosze(paymentRemaining)}
          </div>
        )}
      </Card>

      <Card className="space-y-3 p-4">
        <div>
          <div className="font-medium">Notatka wewnętrzna</div>
          <div className="text-xs text-zinc-500">
            Tylko dla personelu — pacjent jej nie widzi. Można ją dodawać i zmieniać przy każdej wizycie, także starej,
            trwającej i odwołanej.
          </div>
        </div>
        <Textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={4}
          placeholder="Wpisz notatkę do wizyty…"
          aria-label="Notatka wewnętrzna do wizyty"
        />
        <div className="flex items-center gap-3">
          <Button onClick={saveNote} disabled={noteSaving || note === (appt.note ?? "")}>
            {noteSaving ? "Zapisywanie…" : "Zapisz notatkę"}
          </Button>
          {note !== (appt.note ?? "") ? <span className="text-xs text-amber-600">Niezapisane zmiany</span> : null}
        </div>
        <NoteHistory entity="APPOINTMENT" id={id} />
      </Card>

      <Card className="space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-medium">Zużycie preparatów (magazyn)</div>
          {needsConsumptionReview ? (
            <Button
              size="sm"
              onClick={() => {
                consumptionReviewDismissed.current = false;
                setConsumptionReviewOpen(true);
              }}
            >
              Potwierdź zużycie
            </Button>
          ) : null}
        </div>
        {needsConsumptionReview ? (
          <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100">
            Wizyta się odbyła, ale nie zapisano zużycia preparatów.
          </div>
        ) : null}

        <div className="text-sm text-zinc-600 dark:text-zinc-300">
          Sugerowane preparaty dla tej usługi:
          <div className="mt-2 flex flex-wrap gap-2">
            {(appt.service?.suggestedProducts ?? []).map((sp: any) => (
              <div key={sp.id} className="rounded-2xl border bg-zinc-50 px-3 py-1.5 text-xs dark:bg-zinc-900">
                {sp.product.name} • {sp.quantity} {UNIT_LABELS[sp.product.unit] ?? sp.product.unit}
                <SuggestedLotHint lots={sp.lots} />
              </div>
            ))}
            {(appt.service?.suggestedProducts ?? []).length === 0 && (
              <span className="text-xs text-zinc-500">—</span>
            )}
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-5">
          <div className="space-y-2">
            <Label>Produkt</Label>
            <Select value={productId} onValueChange={setProductId}>
              <SelectTrigger>
                <SelectValue placeholder="Wybierz" />
              </SelectTrigger>
              <SelectContent>
                {products.map((p: any) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Magazyn</Label>
            <Select value={warehouseId} onValueChange={setWarehouseId}>
              <SelectTrigger>
                <SelectValue placeholder="Wybierz" />
              </SelectTrigger>
              <SelectContent>
                {warehouses.map((w: any) => (
                  <SelectItem key={w.id} value={w.id}>
                    {w.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Ilość</Label>
            <Input value={qty} onChange={(e) => setQty(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Jednostka miary</Label>
            <Select value={selectedProduct?.unit} disabled>
              <SelectTrigger>
                <SelectValue placeholder="Wybierz produkt" />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(UNIT_LABELS).map(([value, label]) => (
                  <SelectItem key={value} value={value}>{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-end space-y-2">
            <Button onClick={addConsumption} disabled={!productId || !warehouseId}>
              Dodaj zużycie
            </Button>
          </div>
        </div>

        <div className="overflow-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-zinc-500">
              <tr>
                <th className="p-3">Produkt</th>
                <th className="p-3">Magazyn</th>
                <th className="p-3">Ilość</th>
                <th className="p-3">Cena sprzedaży</th>
                <th className="p-3">Wartość</th>
                <th className="p-3">Autor</th>
                <th className="p-3">Data</th>
                <th className="p-3">Status</th>
                <th className="p-3"></th>
              </tr>
            </thead>
            <tbody>
              {(appt.consumptions ?? []).length === 0 && (
                <tr>
                  <td className="p-3 text-zinc-500" colSpan={9}>
                    Brak zużyć.
                  </td>
                </tr>
              )}
              {(appt.consumptions ?? []).map((c: any) => {
                const currentQuantity = String(c.quantity);
                const editedQuantity = consumptionEdits[c.id] ?? currentQuantity;
                const rowValue =
                  c.product.salePrice == null ? null : Number(c.quantity) * c.product.salePrice;
                const busy = consumptionSavingId === c.id;
                return (
                  <tr key={c.id} className="border-t">
                    <td className="p-3">
                      {c.product.name}
                      {Array.isArray(c.lotAllocations) && c.lotAllocations.length > 0 ? (
                        <div className="text-[11px] text-zinc-500">
                          Partia:{" "}
                          {c.lotAllocations
                            .map((lot: { batchNumber: string; serialNumber: string | null; quantity: number }) =>
                              `${lot.batchNumber}${lot.serialNumber ? ` (nr ser. ${lot.serialNumber})` : ""} × ${lot.quantity}`,
                            )
                            .join(", ")}
                        </div>
                      ) : null}
                    </td>
                    <td className="p-3">{c.warehouse?.name ?? "—"}</td>
                    <td className="p-3">
                      <Input
                        className="w-24"
                        value={editedQuantity}
                        onChange={(event) =>
                          setConsumptionEdits((current) => ({
                            ...current,
                            [c.id]: event.target.value,
                          }))
                        }
                      />
                      <span className="mt-1 block text-xs text-zinc-500">
                        {UNIT_LABELS[c.product.unit] ?? c.product.unit}
                      </span>
                      {c.suggestedQuantity ? (
                        <span className="mt-1 block text-xs text-zinc-500">
                          (sugerowano: {c.suggestedQuantity})
                        </span>
                      ) : null}
                    </td>
                    <td className="p-3">{formatPLNFromGrosze(c.product.salePrice)}</td>
                    <td className="p-3 font-medium">{formatPLNFromGrosze(rowValue)}</td>
                    <td className="p-3">{c.createdBy?.name ?? "—"}</td>
                    <td className="p-3">{new Date(c.createdAt).toLocaleString("pl-PL")}</td>
                    <td className="p-3">
                      {c.status === "PENDING" && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
                          Do akceptacji
                        </span>
                      )}
                      {c.status === "APPLIED" && (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300">
                          Zaakceptowano
                        </span>
                      )}
                      {c.status === "REJECTED" && (
                        <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800 dark:bg-red-500/10 dark:text-red-300">
                          Odrzucono
                        </span>
                      )}
                    </td>
                    <td className="p-3 text-right">
                      <div className="flex justify-end gap-2">
                        {c.status === "PENDING" ? (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => reviewAdjustment(c.id, "approve")}
                            >
                              Zaakceptuj
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => reviewAdjustment(c.id, "reject")}
                            >
                              Odrzuć
                            </Button>
                          </>
                        ) : null}
                        <Button
                          size="sm"
                          onClick={() => updateConsumption(c.id)}
                          disabled={busy || editedQuantity === currentQuantity}
                        >
                          {busy ? "..." : "Zapisz"}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-red-600"
                          onClick={() => deleteConsumption(c.id)}
                          disabled={busy}
                        >
                          Usuń
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className={"space-y-4 p-4 " + (isFree ? "hidden" : "")}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-medium">Płatności</div>
          <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-xs text-zinc-600 dark:bg-white/10 dark:text-zinc-300">
            {appt.priceFinal != null ? "Według ceny końcowej" : "Według ceny usługi"}
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-4 dark:border-white/10 dark:bg-white/5">
            <div className="text-xs font-medium text-zinc-500">Do zapłaty</div>
            <div className="mt-1 text-xl font-semibold">{formatPLNFromGrosze(paymentTotal)}</div>
          </div>
          <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-4 dark:border-white/10 dark:bg-white/5">
            <div className="text-xs font-medium text-zinc-500">Opłacono</div>
            <div className="mt-1 text-xl font-semibold text-emerald-700 dark:text-emerald-300">
              {formatPLNFromGrosze(paymentsSum)}
            </div>
          </div>
          <div
            className={
              "rounded-2xl border p-4 " +
              (paymentRemaining > 0
                ? "border-amber-200 bg-amber-50 dark:border-amber-500/30 dark:bg-amber-500/10"
                : "border-emerald-200 bg-emerald-50 dark:border-emerald-500/30 dark:bg-emerald-500/10")
            }
          >
            <div className="text-xs font-medium text-zinc-500">Pozostało</div>
            <div
              className={
                "mt-1 text-xl font-semibold " +
                (paymentRemaining > 0
                  ? "text-amber-800 dark:text-amber-300"
                  : "text-emerald-700 dark:text-emerald-300")
              }
            >
              {formatPLNFromGrosze(paymentRemaining)}
            </div>
          </div>
        </div>

        {paymentOverpaid > 0 ? (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
            Nadpłata: {formatPLNFromGrosze(paymentOverpaid)}
          </div>
        ) : null}

        <div className="grid gap-3 md:grid-cols-3">
          <div className="space-y-2">
            <Label>Metoda</Label>
            <Select
              value={payMethod}
              onValueChange={(value) => {
                setPayMethod(value);
                // Gotówka startuje z pełną należnością (można zmienić); pozostałe metody — puste pole.
                const cashLimit =
                  paymentRemaining +
                  (appt.payments ?? []).filter((p: any) => p.method === "CASH").reduce((sum: number, p: any) => sum + (p.amount ?? 0), 0);
                setPayAmount(value === "CASH" && cashLimit > 0 ? (cashLimit / 100).toFixed(2).replace(".", ",") : "");
                if (value === "VOUCHER" && !payVoucherId && patientVouchers[0]) setPayVoucherId(patientVouchers[0].id);
                if (value === "PACKAGE" && !payPackageId && patientPackages[0]) setPayPackageId(patientPackages[0].id);
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="CASH">Gotówka</SelectItem>
                <SelectItem value="CARD">Karta</SelectItem>
                <SelectItem value="TRANSFER">Przelew</SelectItem>
                <SelectItem value="VOUCHER">Voucher</SelectItem>
                <SelectItem value="PACKAGE">Pakiet</SelectItem>
                <SelectItem value="SPLIT">Płatność dzielona</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {payMethod === "SPLIT" ? (
            <div className="space-y-2 md:col-span-2">
              <Label>Podziel płatność na metody (pozostało {formatPLNFromGrosze(paymentRemaining)})</Label>
              <div className="space-y-2">
                {splitRows.map((row, index) => (
                  <div key={index} className="flex items-center gap-2">
                    <select
                      value={row.method}
                      onChange={(e) =>
                        setSplitRows((current) => current.map((r, i) => (i === index ? { ...r, method: e.target.value } : r)))
                      }
                      className="h-10 rounded-xl border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-zinc-950"
                    >
                      <option value="CASH">Gotówka</option>
                      <option value="CARD">Karta</option>
                      <option value="TRANSFER">Przelew</option>
                    </select>
                    <Input
                      className="max-w-[10rem]"
                      inputMode="decimal"
                      placeholder="kwota"
                      value={row.amount}
                      onChange={(e) => {
                        const value = e.target.value;
                        setSplitRows((current) => {
                          const next = current.map((r, i) => (i === index ? { ...r, amount: value } : r));
                          // Przy dwóch metodach druga kwota liczy się sama (reszta do zapłaty).
                          if (next.length === 2) {
                            const rest = Math.max(0, splitLimit - Math.max(0, parsePLNToGrosze(value) ?? 0));
                            return next.map((r, i) => (i === index ? r : { ...r, amount: rest > 0 ? (rest / 100).toFixed(2).replace(".", ",") : "" }));
                          }
                          return next;
                        });
                      }}
                    />
                    <button
                      type="button"
                      className="rounded-lg px-2 py-1 text-xs text-indigo-700 hover:bg-indigo-50"
                      onClick={() => {
                        const others = splitRows.reduce(
                          (sum, r, i) => sum + (i === index || !r.amount.trim() ? 0 : Math.max(0, parsePLNToGrosze(r.amount) ?? 0)),
                          0,
                        );
                        const rest = Math.max(0, splitLimit - others);
                        setSplitRows((current) => current.map((r, i) => (i === index ? { ...r, amount: (rest / 100).toFixed(2).replace(".", ",") } : r)));
                      }}
                    >
                      reszta
                    </button>
                    {splitRows.length > 2 ? (
                      <button type="button" className="text-red-600" onClick={() => setSplitRows((current) => current.filter((_, i) => i !== index))} aria-label="Usuń wiersz">
                        ✕
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
              <CashChange
                amount={splitRows.filter((r) => r.method === "CASH").reduce((s, r) => s + (r.amount.trim() ? Math.max(0, parsePLNToGrosze(r.amount) ?? 0) : 0), 0)}
              />
              <div className="flex flex-wrap items-center gap-3">
                <Button size="sm" variant="outline" onClick={() => setSplitRows((current) => [...current, { method: "CASH", amount: "" }])}>
                  + wiersz
                </Button>
                <span className={splitTotal > splitLimit ? "text-sm font-medium text-red-600" : "text-sm text-zinc-500"}>
                  Razem {formatPLNFromGrosze(splitTotal)} z {formatPLNFromGrosze(splitLimit)}
                </span>
                <Button onClick={saveSplit} disabled={splitSaving || splitTotal <= 0 || splitTotal > splitLimit}>
                  {splitSaving ? "Zapisywanie…" : "Zapisz płatność dzieloną"}
                </Button>
              </div>
            </div>
          ) : (
            <>
              {payMethod === "VOUCHER" ? (
                <div className="space-y-2">
                  <Label>Voucher</Label>
                  {patientVouchers.length === 0 ? (
                    <div className="rounded-xl border border-dashed p-2.5 text-sm text-zinc-500">
                      Pacjent nie kupił vouchera — wpisz kod vouchera poniżej.
                    </div>
                  ) : (
                    <select
                      value={payVoucherId}
                      onChange={(e) => {
                        setPayVoucherId(e.target.value);
                        setPayAmount("");
                      }}
                      className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-zinc-950"
                    >
                      {patientVouchers.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.code} · {v.title}
                          {v.recipientName ? ` (dla: ${v.recipientName})` : ""} · zostało {formatPLNFromGrosze(v.availableHere)}
                        </option>
                      ))}
                    </select>
                  )}
                  {benefitCodeField}
                </div>
              ) : null}
              {payMethod === "PACKAGE" ? (
                <div className="space-y-2">
                  <Label>Pakiet</Label>
                  {patientPackages.length === 0 ? (
                    <div className="rounded-xl border border-dashed p-2.5 text-sm text-zinc-500">
                      Pacjent nie ma pakietu na tę usługę — pakiet anonimowy wybierzesz kodem poniżej.
                    </div>
                  ) : (
                    <>
                      <select
                        value={payPackageId}
                        onChange={(e) => setPayPackageId(e.target.value)}
                        className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-zinc-950"
                      >
                        {patientPackages.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.code} · {p.title}
                            {p.anonymous ? " (anonimowy)" : ""} · {p.itemServiceName}: zostało {p.availableHere}
                          </option>
                        ))}
                      </select>
                      <div className="flex items-center gap-2 text-sm">
                        <span className="text-zinc-500">Zabiegów z pakietu:</span>
                        <Input
                          className="h-9 w-20"
                          inputMode="numeric"
                          value={paySessions}
                          onChange={(e) => setPaySessions(e.target.value.replace(/\D/g, ""))}
                        />
                      </div>
                    </>
                  )}
                  {benefitCodeField}
                </div>
              ) : null}
              <div className="space-y-2">
                <Label>{payMethod === "PACKAGE" ? "Wartość pokryta pakietem (PLN)" : "Kwota (PLN)"}</Label>
                <div className="flex gap-2">
                  <Input value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setPayAmount((paymentLimitForSelectedMethod / 100).toFixed(2).replace(".", ","))}
                    disabled={paymentLimitForSelectedMethod <= 0}
                  >
                    Całość
                  </Button>
                </div>
              </div>
              {payMethod === "CASH" && enteredPaymentAmount && enteredPaymentAmount > 0 && cashChangeDue === 0 ? (
                <div className="md:col-span-2">
                  <CashChange amount={enteredPaymentAmount} />
                </div>
              ) : null}
              <div className="flex items-end space-y-2">
                <Button
                  onClick={addPayment}
                  disabled={
                    paymentLimitForSelectedMethod <= 0 ||
                    !enteredPaymentAmount ||
                    enteredPaymentAmount <= 0 ||
                    (payMethod !== "CASH" && enteredPaymentAmount > paymentLimitForSelectedMethod) ||
                    (payMethod === "VOUCHER" && !payVoucherId) ||
                    (payMethod === "PACKAGE" && !payPackageId)
                  }
                >
                  Dodaj płatność
                </Button>
              </div>
            </>
          )}
        </div>

        {balanceAfterEnteredPayment === null ? (
          paymentRemaining <= 0 ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
              Wizyta jest opłacona w całości.
            </div>
          ) : (
          <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-sm text-zinc-600 dark:border-white/10 dark:bg-white/5 dark:text-zinc-300">
            {selectedMethodAmount > 0 ? (
              <>
                Dla metody {PAYMENT_METHOD_LABELS[payMethod] ?? payMethod} zapisano obecnie{" "}
                {formatPLNFromGrosze(selectedMethodAmount)}. Nowa kwota zastąpi tę wartość.
              </>
            ) : (
              <>
                Do rozliczenia pozostało {formatPLNFromGrosze(paymentRemaining)}. Możesz dodać płatność częściową.
              </>
            )}
          </div>
          )
        ) : balanceAfterEnteredPayment > 0 ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
            Po dodaniu tej płatności pozostanie {formatPLNFromGrosze(balanceAfterEnteredPayment)} do zapłaty.
          </div>
        ) : balanceAfterEnteredPayment === 0 ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
            {cashChangeDue > 0 ? (
              <>
                Klient daje {formatPLNFromGrosze(enteredPaymentAmount ?? 0)} — do wydania{" "}
                <span className="text-lg font-semibold">{formatPLNFromGrosze(cashChangeDue)}</span>. Zapisana zostanie należność{" "}
                {formatPLNFromGrosze(paymentLimitForSelectedMethod)} i wizyta zostanie rozliczona w całości.
              </>
            ) : (
              "Ta płatność rozliczy wizytę w całości."
            )}
          </div>
        ) : (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
            Kwota przekracza pozostałą należność o {formatPLNFromGrosze(Math.abs(balanceAfterEnteredPayment))}.
          </div>
        )}

        <div className="overflow-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-zinc-500">
              <tr>
                <th className="p-3">Data</th>
                <th className="p-3">Metoda</th>
                <th className="p-3">Kwota</th>
                <th className="p-3 text-right">Akcje</th>
              </tr>
            </thead>
            <tbody>
              {(appt.payments ?? []).length === 0 && (
                <tr>
                  <td className="p-3 text-zinc-500" colSpan={4}>
                    Brak płatności.
                  </td>
                </tr>
              )}
              {(appt.payments ?? []).map((p: any) => (
                <tr key={p.id} className="border-t">
                  <td className="p-3">{new Date(p.createdAt).toLocaleString("pl-PL")}</td>
                  <td className="p-3">
                    {PAYMENT_METHOD_LABELS[p.method] ?? p.method}
                    {paymentRefs[p.id] ? <div className="text-xs text-zinc-500">{paymentRefs[p.id]}</div> : null}
                  </td>
                  <td className="p-3">
                    {editingPaymentId === p.id ? (
                      <Input
                        value={editingPaymentAmount}
                        onChange={(e) => setEditingPaymentAmount(e.target.value)}
                        className="h-8 w-28"
                        autoFocus
                      />
                    ) : (
                      formatPLNFromGrosze(p.amount)
                    )}
                  </td>
                  <td className="p-3">
                    <div className="flex items-center justify-end gap-2">
                      {editingPaymentId === p.id ? (
                        <>
                          <Button
                            size="sm"
                            onClick={() => saveEditedPayment(p.id)}
                            disabled={paymentBusyId === p.id}
                          >
                            {paymentBusyId === p.id ? "…" : "Zapisz"}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={cancelEditPayment}
                            disabled={paymentBusyId === p.id}
                          >
                            Anuluj
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => startEditPayment(p)}
                            disabled={paymentBusyId !== null}
                          >
                            Zmień kwotę
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="border-red-300 text-red-600 hover:bg-red-50 dark:border-red-500/40 dark:hover:bg-red-500/10"
                            onClick={() => deletePayment(p)}
                            disabled={paymentBusyId !== null}
                          >
                            {paymentBusyId === p.id ? "…" : "Usuń"}
                          </Button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {appt.invoiceRequested ? (
        <div className="space-y-2 rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-100">
          <div className="font-semibold">Klient prosi o fakturę</div>
          <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[auto_1fr]">
            <dt className="text-sky-700 dark:text-sky-300">Nazwa firmy</dt>
            <dd className="font-medium">{appt.invoiceCompanyName ?? "—"}</dd>
            <dt className="text-sky-700 dark:text-sky-300">NIP</dt>
            <dd className="font-medium tabular-nums">{appt.invoiceNip ?? "—"}</dd>
            <dt className="text-sky-700 dark:text-sky-300">Adres</dt>
            <dd className="font-medium">{appt.invoiceAddress ?? "— (do uzupełnienia z klientem)"}</dd>
          </dl>
        </div>
      ) : null}

      <div
        className={
          "rounded-xl border p-3 text-sm " +
          (appt.imageConsent
            ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
            : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300")
        }
      >
        {appt.imageConsent
          ? "Pacjent wyraził zgodę na wykorzystanie zdjęć tej wizyty (panel klienta i media społecznościowe)."
          : "Pacjent nie wyraził zgody na wykorzystanie zdjęć tej wizyty."}
      </div>

      <AppointmentPhotos
        appointmentId={id}
        photoBefore={appt.photoBefore}
        photoAfter={appt.photoAfter}
        onChanged={() => mutate()}
      />

      <ConsumptionReviewDialog
        open={consumptionReviewOpen}
        onOpenChange={(open) => {
          setConsumptionReviewOpen(open);
          if (!open) consumptionReviewDismissed.current = true;
        }}
        appointmentId={id}
        serviceId={appt.serviceId ?? null}
        serviceName={appt.customServiceName || appt.service?.name || "zabieg"}
        suggestions={(appt.service?.suggestedProducts ?? []).map((sp: any) => ({
          productId: sp.productId,
          quantity: sp.quantity,
        }))}
        products={products}
        warehouses={warehouses}
        stocks={data?.stocks ?? []}
        onSaved={() => mutate()}
      />
    </div>
  );
}
