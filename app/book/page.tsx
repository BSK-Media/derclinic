"use client";

import { botGuardFields } from "@/lib/bot-guard-client";
import { HoneypotField } from "@/components/honeypot-field";
import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import useSWR from "swr";
import { Raleway } from "next/font/google";
import { CheckCircle2, ChevronLeft, ChevronRight, Loader2, Sparkles, Check, Calendar as CalendarIcon, Menu, X, ChevronDown, SlidersHorizontal, Instagram, Facebook, Phone, Mail, MapPin } from "lucide-react";
import { formatPLNFromGrosze } from "@/lib/money";
import { normalizeNip } from "@/lib/vat";
import { PRIVACY_URL, TERMS_URL } from "@/lib/legal";
import { ProcedureConsentPanel } from "@/components/procedure-consent-panel";
import { InstallAppButton } from "@/components/install-app";
import { PaymentRequestPanel } from "@/components/payment-request-panel";
import { maxRedeemablePoints, discountForPoints } from "@/lib/loyalty";
import { requiresFullPrepayment, resolvePaymentDue, depositAmountGrosze, type PaymentChoice } from "@/lib/booking-payment";
import { PASSWORD_REQUIREMENTS_HINT, validatePassword } from "@/lib/password-policy";
import { GoogleLoginButton, GoogleLoginDivider, googleErrorMessage } from "@/components/google-login-button";
import { FacebookLoginButton, facebookErrorMessage } from "@/components/facebook-login-button";

// Czcionka używana WYŁĄCZNIE w nagłówku (SiteHeader) — potwierdzona wprost z
// computed CSS elementu .navbar na derclinic.pl: font-family: Raleway, sans-serif,
// font-size: 16px, font-weight: 400. Reszta aplikacji zostaje przy domyślnym
// systemowym foncie Tailwinda.
const headerFont = Raleway({ subsets: ["latin", "latin-ext"], weight: ["400", "500", "600", "700"], display: "swap" });

async function fetcher(url: string) {
  const response = await fetch(url);
  const data = await response.json();
  if (!response.ok) throw new Error(data?.message || "Nie udało się pobrać danych");
  return data;
}

type Location = { id: string; name: string };
type Specialist = {
  id: string;
  name: string;
  jobTitle: string | null;
  specialization: string | null;
  avatarUrl: string | null;
  locationId: string;
  serviceIds: string[];
};
type Service = {
  id: string;
  name: string;
  category: string | null;
  categoryColor: string | null;
  description: string | null;
  durationMin: number;
  price: number | null;
};
type MultiSlot = { time: string; specialistId: string; specialistName: string };

const ANY_SPECIALIST = "__ANY__";
const STEP_LABELS = ["Lokalizacja", "Zabieg", "Specjalista", "Termin", "Dane kontaktowe"];

// Numer telefonu w formularzu to zawsze polski numer krajowy (9 cyfr) —
// prefiks +48 jest stały i doklejany automatycznie przy wysyłce. Pole samo
// odrzuca litery/znaki specjalne i przycina do 9 cyfr, spacje między
// cyframi są dozwolone wyłącznie jako separator wizualny.
function sanitizePhoneInput(raw: string) {
  let digitsCount = 0;
  let result = "";
  for (const char of raw) {
    if (char === " ") {
      result += char;
      continue;
    }
    if (/\d/.test(char)) {
      if (digitsCount >= 9) continue;
      digitsCount += 1;
      result += char;
    }
  }
  return result;
}

function phoneDigitsOnly(value: string) {
  return value.replace(/\D/g, "");
}

function warsawTodayInput() {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Warsaw",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(new Date());
}

function addDaysToInput(value: string, days: number) {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

function formatDateLabel(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("pl-PL", { weekday: "short", day: "numeric", month: "long" }).format(
    new Date(Date.UTC(year, month - 1, day)),
  );
}

function formatWeekdayShort(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("pl-PL", { weekday: "short" }).format(new Date(Date.UTC(year, month - 1, day)));
}

function dayOfMonth(value: string) {
  return Number(value.split("-")[2]);
}

function pad2(value: number) {
  return String(value).padStart(2, "0");
}

function monthLabel(year: number, month: number) {
  return new Intl.DateTimeFormat("pl-PL", { month: "long", year: "numeric" }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  );
}

// Siatka miesiąca (poniedziałek jako pierwszy dzień tygodnia); puste komórki na dni spoza miesiąca.
function buildMonthGrid(year: number, month: number) {
  const firstOfMonth = new Date(Date.UTC(year, month - 1, 1));
  const startWeekday = (firstOfMonth.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells: (string | null)[] = [];
  for (let i = 0; i < startWeekday; i += 1) cells.push(null);
  for (let day = 1; day <= daysInMonth; day += 1) cells.push(`${year}-${pad2(month)}-${pad2(day)}`);
  return cells;
}

function StepProgress({ step }: { step: number }) {
  return (
    <div className="mb-8 flex items-center justify-center gap-2">
      {STEP_LABELS.map((label, index) => (
        <React.Fragment key={label}>
          <div className="flex flex-col items-center gap-1.5">
            <div
              className={
                "flex h-8 w-8 items-center justify-center rounded-full text-sm font-semibold transition " +
                (index < step
                  ? "bg-emerald-600 text-white"
                  : index === step
                    ? "bg-emerald-100 text-emerald-800 ring-2 ring-emerald-500"
                    : "bg-zinc-100 text-zinc-400")
              }
            >
              {index < step ? <CheckCircle2 className="h-4 w-4" /> : index + 1}
            </div>
            <span
              className={
                "hidden whitespace-nowrap text-[11px] font-medium sm:block " +
                (index <= step ? "text-zinc-700" : "text-zinc-400")
              }
            >
              {label}
            </span>
          </div>
          {index < STEP_LABELS.length - 1 ? (
            <div className={"h-px w-6 sm:w-10 " + (index < step ? "bg-emerald-500" : "bg-zinc-200")} />
          ) : null}
        </React.Fragment>
      ))}
    </div>
  );
}

export default function PublicBookingPage() {
  const { data, isLoading, error } = useSWR("/api/public/booking-data", fetcher);
  const locations: Location[] = data?.locations ?? [];
  const specialists: Specialist[] = data?.specialists ?? [];
  const services: Service[] = data?.services ?? [];

  const [step, setStep] = React.useState(0);
  const [locationId, setLocationId] = React.useState("");
  const [serviceId, setServiceId] = React.useState("");
  const [specialistId, setSpecialistId] = React.useState(""); // konkretne id albo ANY_SPECIALIST
  const [serviceQuery, setServiceQuery] = React.useState("");
  const [excludedCategories, setExcludedCategories] = React.useState<Set<string>>(new Set());
  const [mobileFiltersOpen, setMobileFiltersOpen] = React.useState(false);
  const [date, setDate] = React.useState(() => warsawTodayInput());
  const [weekStart, setWeekStart] = React.useState(() => warsawTodayInput());
  const [calendarOpen, setCalendarOpen] = React.useState(false);
  const [time, setTime] = React.useState("");
  const [pickedSpecialist, setPickedSpecialist] = React.useState<{ id: string; name: string } | null>(null);

  const [firstName, setFirstName] = React.useState("");
  const [lastName, setLastName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [note, setNote] = React.useState("");
  // Zgoda na wizerunek (zdjęcia przed/po) — wyrażana od nowa przy KAŻDEJ
  // rezerwacji, w przeciwieństwie do zgód RODO/marketing w panelu klienta,
  // które są jednorazowe. Docelowo podłączymy to pod rządowy system zgód —
  // na razie zwykły checkbox.
  const [imageConsent, setImageConsent] = React.useState(false);
  // Obowiązkowa akceptacja regulaminu (ostatni krok rezerwacji).
  const [termsAccepted, setTermsAccepted] = React.useState(false);
  // Faktura na życzenie: po zaznaczeniu pokazujemy pola z danymi firmy.
  const [wantsInvoice, setWantsInvoice] = React.useState(false);
  const [invoiceNip, setInvoiceNip] = React.useState("");
  const [invoiceCompanyName, setInvoiceCompanyName] = React.useState("");
  const [invoiceAddress, setInvoiceAddress] = React.useState("");
  // Link do zgody na zabieg zwracany po rezerwacji (działa też dla gościa bez konta).
  const [consentTokenValue, setConsentTokenValue] = React.useState<string | null>(null);
  const [accountMode, setAccountMode] = React.useState<"guest" | "register">("guest");
  const [password, setPassword] = React.useState("");
  const [passwordConfirm, setPasswordConfirm] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [submitError, setSubmitError] = React.useState("");
  // Rezerwacja online zablokowana przez personel — pokazujemy neutralny komunikat z telefonem do recepcji.
  const [blockedPhone, setBlockedPhone] = React.useState<string | null>(null);
  const [confirmedAt, setConfirmedAt] = React.useState<string | null>(null);
  const [accountCreated, setAccountCreated] = React.useState(false);
  // Prośba o konto przy rezerwacji, ale logowanie tym hasłem się nie udało —
  // numer ma już konto (serwer celowo tego nie ujawnia w odpowiedzi rezerwacji).
  const [accountNotCreated, setAccountNotCreated] = React.useState(false);
  const [bookedAsLoggedIn, setBookedAsLoggedIn] = React.useState(false);
  const [loyaltyPointsUsed, setLoyaltyPointsUsed] = React.useState(0);
  const [loyaltyDiscountAmount, setLoyaltyDiscountAmount] = React.useState(0);
  // Płatność przy rezerwacji (demo — patrz lib/booking-payment.ts). Domyślnie
  // proponujemy zaliczkę, jeśli usługa na to pozwala; dla usług powyżej progu
  // wybór i tak jest wymuszany na pełną kwotę (patrz requiresFullPrepayment niżej).
  const [paymentChoice, setPaymentChoice] = React.useState<PaymentChoice>("DEPOSIT_10");
  // Płatność do uregulowania po rezerwacji (BLIK / przelew): token do panelu płatności.
  const [paymentTokenValue, setPaymentTokenValue] = React.useState<string | null>(null);
  // Zatrzymanie terminu na czas płatności: wizyty jeszcze nie ma, powstaje po "Dokonałem płatności".
  const [holdTokenValue, setHoldTokenValue] = React.useState<string | null>(null);
  const [holdInfo, setHoldInfo] = React.useState<{ startsAt: string; amountDue: number } | null>(null);
  const [paymentReference, setPaymentReference] = React.useState<string | null>(null);
  const [amountDue, setAmountDue] = React.useState(0);
  const [amountRemaining, setAmountRemaining] = React.useState(0);

  // Sesja pacjenta (panel klienta) — jeśli osoba rezerwująca jest już
  // zalogowana (albo zaloguje się w trakcie wypełniania kroku 4), wizyta
  // trafia od razu na jej konto zamiast tworzyć nowy rekord gościa.
  type LoggedInPatient = { id: string; name: string; phone: string | null; email: string | null; loyaltyPoints?: number };
  const [loggedInPatient, setLoggedInPatient] = React.useState<LoggedInPatient | null>(null);
  const [showInlineLogin, setShowInlineLogin] = React.useState(false);
  const [loginPhone, setLoginPhone] = React.useState("");
  const [loginPassword, setLoginPassword] = React.useState("");
  const [loginError, setLoginError] = React.useState("");
  const [loginSubmitting, setLoginSubmitting] = React.useState(false);
  // Punkty lojalnościowe do wykorzystania jako rabat (1 pkt = 1 zł) — tylko
  // dla zalogowanego pacjenta. Fioletowy akcent w UI, zgodnie z resztą
  // programu punktowego w aplikacji.
  const [pointsToRedeem, setPointsToRedeem] = React.useState(0);

  const refreshPatientSession = React.useCallback(async () => {
    try {
      const response = await fetch("/api/patient/me");
      const result = await response.json().catch(() => ({}));
      if (result?.ok && result.patient) {
        setLoggedInPatient(result.patient);
        const parts = String(result.patient.name || "").trim().split(/\s+/);
        setFirstName(parts[0] || "");
        setLastName(parts.slice(1).join(" ") || "");
        if (result.patient.phone) setPhone(sanitizePhoneInput(result.patient.phone.replace(/^\+48/, "")));
        if (result.patient.email) setEmail(result.patient.email);
        return true;
      }
      setLoggedInPatient(null);
      return false;
    } catch {
      setLoggedInPatient(null);
      return false;
    }
  }, []);

  // Sprawdzamy sesję raz przy wejściu na stronę rezerwacji — obsługuje
  // przypadek, gdy klient wszedł na /book będąc już zalogowanym w panelu.
  React.useEffect(() => {
    refreshPatientSession();
  }, [refreshPatientSession]);

  async function submitInlineLogin() {
    setLoginError("");
    const digits = phoneDigitsOnly(loginPhone);
    if (digits.length !== 9) {
      setLoginError("Podaj prawidłowy 9-cyfrowy numer telefonu");
      return;
    }
    if (!loginPassword) {
      setLoginError("Podaj hasło");
      return;
    }
    setLoginSubmitting(true);
    try {
      const response = await fetch("/api/patient/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ phone: `+48${digits}`, password: loginPassword }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result?.ok) {
        setLoginError(result?.message || "Nie udało się zalogować");
        return;
      }
      await refreshPatientSession();
      setShowInlineLogin(false);
      setLoginPhone("");
      setLoginPassword("");
    } catch {
      setLoginError("Nie udało się połączyć z serwerem. Spróbuj ponownie.");
    } finally {
      setLoginSubmitting(false);
    }
  }

  async function logoutInline() {
    try {
      await fetch("/api/patient/logout", { method: "POST" });
    } catch {
      // Nawet jeśli zapytanie się nie powiedzie, i tak czyścimy stan lokalny.
    }
    setLoggedInPatient(null);
    setFirstName("");
    setLastName("");
    setPhone("");
    setEmail("");
  }

  // Jedna lokalizacja — pomijamy krok wyboru.
  React.useEffect(() => {
    if (locations.length === 1 && !locationId) setLocationId(locations[0].id);
  }, [locations, locationId]);

  // Wejście z linku "Umów wizytę" na stronie zabiegu (/book?serviceId=...) —
  // gdy tylko lokalizacja jest już ustalona (automatycznie dla jedynej
  // lokalizacji, albo po wyborze przez użytkownika) i lista usług załadowana,
  // od razu wybieramy wskazany zabieg i przechodzimy dalej — tak samo jak
  // przy ręcznym kliknięciu usługi w kroku 2.
  const appliedServicePreselect = React.useRef(false);

  // Powrót z logowania przez Google w kroku "Dane kontaktowe": pełne
  // przekierowanie do Google kasuje stan formularza, więc wybór (lokalizacja,
  // zabieg, specjalista, termin) wraca w adresie (/book?wznow=1&...) i jest tu
  // odtwarzany. Sam termin i tak jest ponownie sprawdzany przy zapisie wizyty.
  const [googleError, setGoogleError] = React.useState("");
  // Ekran płatności i ekran potwierdzenia (zgoda) zastępują formularz — zaczynamy od góry strony,
  // a nie od miejsca, w którym była przewinięta poprzednia treść.
  // Każdy krok rezerwacji (lokalizacja → zabieg → specjalista → termin → dane) zaczyna się od góry strony,
  // także gdy poprzedni ekran był przewinięty nisko.
  React.useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [step]);

  const onPaymentStep = Boolean(holdTokenValue && holdInfo && !confirmedAt);
  React.useEffect(() => {
    if (onPaymentStep || confirmedAt) window.scrollTo({ top: 0, behavior: "instant" });
  }, [onPaymentStep, confirmedAt]);

  React.useEffect(() => {
    if (appliedServicePreselect.current) return;
    if (services.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("wznow") !== "1") return;
    appliedServicePreselect.current = true;
    setGoogleError(googleErrorMessage(params.get("google")) || facebookErrorMessage(params.get("facebook")));
    window.history.replaceState(null, "", "/book");

    const resumeLocationId = params.get("locationId") || "";
    const resumeServiceId = params.get("serviceId") || "";
    const resumeDate = params.get("date") || "";
    const resumeTime = params.get("time") || "";
    const resumeSpecialist = specialists.find((s) => s.id === params.get("specialistId"));
    if (
      !locations.some((l) => l.id === resumeLocationId) ||
      !services.some((s) => s.id === resumeServiceId) ||
      !resumeSpecialist ||
      !/^\d{4}-\d{2}-\d{2}$/.test(resumeDate) ||
      !/^\d{2}:\d{2}$/.test(resumeTime)
    ) {
      return;
    }
    const todayInput = warsawTodayInput();
    if (resumeDate < todayInput) return;

    setLocationId(resumeLocationId);
    setServiceId(resumeServiceId);
    if (params.get("dowolny") === "1") {
      setSpecialistId(ANY_SPECIALIST);
      setPickedSpecialist({ id: resumeSpecialist.id, name: resumeSpecialist.name });
    } else {
      setSpecialistId(resumeSpecialist.id);
      setPickedSpecialist(null);
    }
    setDate(resumeDate);
    const idealStart = addDaysToInput(resumeDate, -3);
    setWeekStart(idealStart < todayInput ? todayInput : idealStart);
    setTime(resumeTime);
    setStep(4);
  }, [services, specialists, locations]);

  React.useEffect(() => {
    if (appliedServicePreselect.current) return;
    if (!locationId || services.length === 0) return;
    const presetServiceId = new URLSearchParams(window.location.search).get("serviceId");
    appliedServicePreselect.current = true;
    if (presetServiceId && services.some((s) => s.id === presetServiceId)) {
      selectService(presetServiceId);
    }
  }, [locationId, services]);

  const calendarRef = React.useRef<HTMLDivElement | null>(null);
  const [calendarMonth, setCalendarMonth] = React.useState(() => {
    const [y, m] = date.split("-").map(Number);
    return { year: y, month: m };
  });

  React.useEffect(() => {
    if (!calendarOpen) return;
    const [y, m] = date.split("-").map(Number);
    setCalendarMonth({ year: y, month: m });
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (calendarRef.current && !calendarRef.current.contains(event.target as Node)) setCalendarOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
    };
  }, [calendarOpen, date]);

  const allCategories = React.useMemo(() => {
    const seen = new Set<string>();
    const ordered: string[] = [];
    for (const service of services) {
      const category = service.category || "Pozostałe zabiegi";
      if (!seen.has(category)) {
        seen.add(category);
        ordered.push(category);
      }
    }
    return ordered;
  }, [services]);

  function toggleCategory(category: string) {
    setExcludedCategories((current) => {
      const next = new Set(current);
      if (next.has(category)) next.delete(category);
      else next.add(category);
      return next;
    });
  }

  function toggleAllCategories() {
    setExcludedCategories((current) => (current.size === 0 ? new Set(allCategories) : new Set()));
  }

  const filteredServices = React.useMemo(() => {
    const q = serviceQuery.trim().toLowerCase();
    return services.filter((service) => {
      const category = service.category || "Pozostałe zabiegi";
      // Aktywne wyszukiwanie działa niezależnie od zaznaczonych kategorii —
      // filtr kategorii ma pomagać w przeglądaniu, a nie ograniczać wyniki
      // wyszukiwania frazy. Kategorie liczą się tylko wtedy, gdy pole
      // wyszukiwania jest puste.
      if (!q) {
        return !excludedCategories.has(category);
      }
      return service.name.toLowerCase().includes(q) || category.toLowerCase().includes(q);
    });
  }, [services, serviceQuery, excludedCategories]);

  const servicesByCategory = React.useMemo(() => {
    const groups = new Map<string, Service[]>();
    for (const service of filteredServices) {
      const key = service.category || "Pozostałe zabiegi";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(service);
    }
    return [...groups.entries()];
  }, [filteredServices]);

  const selectedService = services.find((s) => s.id === serviceId) ?? null;

  // Zabezpieczenie przed nieaktualną wartością suwaka punktów — np. po
  // zmianie zabiegu (inna cena, inny limit) albo wylogowaniu w trakcie.
  React.useEffect(() => {
    if (!loggedInPatient) {
      setPointsToRedeem(0);
      return;
    }
    const max = maxRedeemablePoints(loggedInPatient.loyaltyPoints ?? 0, selectedService?.price ?? 0);
    setPointsToRedeem((current) => Math.min(current, max));
  }, [serviceId, loggedInPatient, selectedService?.price]);

  // Usługi powyżej progu pełnej przedpłaty nie pozwalają na wybór zaliczki —
  // jeśli klient wcześniej wybrał inny zabieg z zaliczką, a potem wrócił i
  // zmienił zabieg na taki, który wymaga pełnej kwoty, wymuszamy to w stanie.
  React.useEffect(() => {
    if (requiresFullPrepayment(selectedService?.price)) {
      setPaymentChoice("FULL");
    }
  }, [selectedService?.price]);

  const amountOwedGrosze = Math.max(0, (selectedService?.price ?? 0) - discountForPoints(pointsToRedeem));
  const mustPayFullNow = requiresFullPrepayment(selectedService?.price ?? null);
  const paymentDue = resolvePaymentDue({
    servicePriceGrosze: selectedService?.price ?? null,
    amountOwedGrosze,
    choice: paymentChoice,
  });

  // Specjaliści wykonujący wybrany zabieg w wybranej lokalizacji.
  const qualifyingSpecialists = React.useMemo(() => {
    if (!serviceId) return [];
    return specialists.filter((s) => (!locationId || s.locationId === locationId) && s.serviceIds.includes(serviceId));
  }, [specialists, serviceId, locationId]);

  const selectedSpecialist =
    specialistId && specialistId !== ANY_SPECIALIST ? specialists.find((s) => s.id === specialistId) ?? null : null;
  const isAnySpecialist = specialistId === ANY_SPECIALIST;

  // Adres powrotu po logowaniu przez Google — niesie bieżący wybór, żeby po
  // przekierowaniu wrócić prosto do kroku "Dane kontaktowe" (patrz efekt "wznow").
  const googleReturnTo =
    "/book?" +
    new URLSearchParams({
      wznow: "1",
      locationId,
      serviceId,
      specialistId: (isAnySpecialist ? pickedSpecialist?.id : specialistId) || "",
      ...(isAnySpecialist ? { dowolny: "1" } : {}),
      date,
      time,
    }).toString();

  const displaySpecialistName = isAnySpecialist
    ? pickedSpecialist?.name ?? null
    : selectedSpecialist?.name ?? null;

  const weekDays = React.useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDaysToInput(weekStart, i)),
    [weekStart],
  );

  // Dostępność dla konkretnego, wybranego specjalisty.
  const { data: singleAvailability, isLoading: loadingSingleSlots } = useSWR(
    !isAnySpecialist && specialistId && serviceId && date
      ? `/api/public/availability?specialistId=${specialistId}&serviceId=${serviceId}&date=${date}`
      : null,
    fetcher,
  );
  // Zbiorcza dostępność, gdy klient nie wybiera konkretnego specjalisty.
  const { data: multiAvailability, isLoading: loadingMultiSlots } = useSWR(
    isAnySpecialist && serviceId && date
      ? `/api/public/availability-multi?serviceId=${serviceId}&locationId=${locationId}&date=${date}`
      : null,
    fetcher,
  );
  // Zbiorcze "czy dzień ma jakikolwiek wolny termin" dla całego widocznego tygodnia —
  // pozwala wyszarzyć puste dni na pasku bez odpytywania osobno za każdy dzień.
  const { data: weekAvailability } = useSWR(
    serviceId && (specialistId === ANY_SPECIALIST ? locationId : specialistId)
      ? `/api/public/availability-days?serviceId=${serviceId}&dates=${weekDays.join(",")}` +
        (isAnySpecialist ? `&locationId=${locationId}` : `&specialistId=${specialistId}`)
      : null,
    fetcher,
  );
  const dayHasSlots: Record<string, boolean> = weekAvailability?.days ?? {};

  const singleSlots: string[] = singleAvailability?.slots ?? [];
  const multiSlots: MultiSlot[] = multiAvailability?.slots ?? [];
  const loadingSlots = isAnySpecialist ? loadingMultiSlots : loadingSingleSlots;

  function goToStep(target: number) {
    setStep(target);
  }

  function selectLocation(id: string) {
    setLocationId(id);
    setServiceId("");
    setSpecialistId("");
    setPickedSpecialist(null);
    setTime("");
    goToStep(1);
  }

  function selectService(id: string) {
    setServiceId(id);
    setSpecialistId("");
    setPickedSpecialist(null);
    setTime("");

    const qualifying = specialists.filter(
      (s) => (!locationId || s.locationId === locationId) && s.serviceIds.includes(id),
    );
    if (qualifying.length === 1) {
      // Tylko jeden specjalista wykonuje ten zabieg — nie ma czego wybierać.
      setSpecialistId(qualifying[0].id);
      goToStep(3);
    } else {
      goToStep(2);
    }
  }

  function selectSpecialist(id: string) {
    setSpecialistId(id);
    setPickedSpecialist(null);
    setTime("");
    goToStep(3);
  }

  function selectAnySpecialist() {
    setSpecialistId(ANY_SPECIALIST);
    setPickedSpecialist(null);
    setTime("");
    goToStep(3);
  }

  function selectSingleTime(slot: string) {
    setTime(slot);
    goToStep(4);
  }

  function selectMultiTime(slot: MultiSlot) {
    setTime(slot.time);
    setPickedSpecialist({ id: slot.specialistId, name: slot.specialistName });
    goToStep(4);
  }

  const today = warsawTodayInput();
  const maxDate = addDaysToInput(today, 60);

  const canGoPrevWeek = weekStart > today;
  const canGoNextWeek = addDaysToInput(weekStart, 7) <= maxDate;

  function goPrevWeek() {
    setWeekStart((current) => {
      const candidate = addDaysToInput(current, -7);
      return candidate < today ? today : candidate;
    });
  }

  function goNextWeek() {
    if (!canGoNextWeek) return;
    setWeekStart((current) => addDaysToInput(current, 7));
  }

  function pickDate(value: string) {
    setDate(value);
    const idealStart = addDaysToInput(value, -3);
    setWeekStart(idealStart < today ? today : idealStart);
    setTime("");
  }

  function pickDateFromCalendar(value: string) {
    pickDate(value);
    setCalendarOpen(false);
  }

  async function submitBooking() {
    setSubmitError("");
    if (!firstName.trim() || !lastName.trim() || !phone.trim() || !email.trim()) {
      setSubmitError("Podaj imię, nazwisko, numer telefonu i adres e-mail");
      return;
    }
    const phoneDigits = phoneDigitsOnly(phone);
    if (phoneDigits.length !== 9) {
      setSubmitError("Podaj prawidłowy 9-cyfrowy numer telefonu");
      return;
    }
    const trimmedEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/.test(trimmedEmail)) {
      setSubmitError("Niepoprawny adres e-mail");
      return;
    }
    if (accountMode === "register" && !loggedInPatient) {
      const passwordIssue = validatePassword(password);
      if (passwordIssue) {
        setSubmitError(passwordIssue);
        return;
      }
      if (password !== passwordConfirm) {
        setSubmitError("Podane hasła różnią się od siebie");
        return;
      }
    }
    if (wantsInvoice) {
      if (!normalizeNip(invoiceNip)) {
        setSubmitError("Podaj prawidłowy NIP (10 cyfr).");
        return;
      }
      if (invoiceCompanyName.trim().length < 2) {
        setSubmitError("Podaj nazwę firmy do faktury.");
        return;
      }
    }
    if (!termsAccepted) {
      setSubmitError("Aby zarezerwować wizytę, zaakceptuj regulamin.");
      return;
    }
    const finalSpecialistId = isAnySpecialist ? pickedSpecialist?.id : specialistId;
    if (!finalSpecialistId) {
      setSubmitError("Wybierz termin ponownie");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/public/appointments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          locationId,
          specialistId: finalSpecialistId,
          serviceId,
          date,
          time,
          ...botGuardFields(),
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          phone: `+48${phoneDigitsOnly(phone)}`,
          email: email.trim(),
          note: note.trim() || undefined,
          password: accountMode === "register" && !loggedInPatient ? password : undefined,
          pointsToRedeem: loggedInPatient && pointsToRedeem > 0 ? pointsToRedeem : undefined,
          paymentChoice,
          imageConsent,
          invoiceRequested: wantsInvoice,
          invoiceNip: wantsInvoice ? invoiceNip.trim() : undefined,
          invoiceCompanyName: wantsInvoice ? invoiceCompanyName.trim() : undefined,
          invoiceAddress: wantsInvoice ? invoiceAddress.trim() || undefined : undefined,
          termsAccepted,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (result?.blocked) {
        setSubmitError("");
        setBlockedPhone(String(result.phone || ""));
        return;
      }
      if (!response.ok || !result?.ok) {
        setSubmitError(result?.message || "Nie udało się zapisać wizyty. Spróbuj ponownie.");
        return;
      }
      if (result.hold) {
        // Płatna usługa: termin jest zatrzymany, a wizyta powstanie po
        // wybraniu metody płatności i kliknięciu "Dokonałem płatności".
        setHoldTokenValue(String(result.holdToken));
        setHoldInfo({ startsAt: String(result.startsAt), amountDue: Number(result.amountDue) || 0 });
        setAmountRemaining(Number(result.amountRemaining) || 0);
        return;
      }
      await applyBookingSuccess(result);
    } finally {
      setSubmitting(false);
    }
  }

  // Wizyta została zapisana (od razu — usługa bez opłaty — albo po zgłoszeniu płatności).
  async function applyBookingSuccess(result: Record<string, unknown>) {
    if (accountMode === "register" && !loggedInPatient) {
      // Serwer nie mówi, czy konto powstało (ochrona przed sprawdzaniem, kto
      // jest pacjentem kliniki). Próbujemy się zalogować podanym hasłem:
      // udane logowanie = konto założone teraz.
      const login = await fetch("/api/patient/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ phone: `+48${phoneDigitsOnly(phone)}`, password }),
      })
        .then((r) => r.json())
        .catch(() => ({}));
      setAccountCreated(Boolean(login?.ok));
      setAccountNotCreated(!login?.ok);
    }
    setConsentTokenValue(typeof result.consentToken === "string" ? result.consentToken : null);
    setBookedAsLoggedIn(Boolean(result.bookedAsLoggedIn));
    setLoyaltyPointsUsed(Number(result.loyaltyPointsUsed) || 0);
    setLoyaltyDiscountAmount(Number(result.loyaltyDiscountAmount) || 0);
    setAmountDue(Number(result.amountDue) || 0);
    setAmountRemaining(Number(result.amountRemaining) || 0);
    setPaymentReference(typeof result.paymentReference === "string" ? result.paymentReference : null);
    setConfirmedAt(String(result.startsAt));
  }

  // Krok płatności: wizyty jeszcze nie ma — jest tylko zatrzymany termin. Przycisk
  // przejścia do panelu klienta pojawia się dopiero na ekranie po zgłoszeniu płatności.
  if (holdTokenValue && holdInfo && !confirmedAt) {
    return (
      <BookingShell>
        <div className="mx-auto max-w-md space-y-4 py-8">
          <div>
            <h1 className="text-2xl font-semibold text-zinc-900">Opłać rezerwację</h1>
            <p className="mt-1 text-sm text-zinc-500">
              {displaySpecialistName} — {selectedService?.name},{" "}
              {new Date(holdInfo.startsAt).toLocaleString("pl-PL", {
                weekday: "long",
                day: "2-digit",
                month: "long",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </p>
            <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Rezerwacja zostanie zapisana po opłaceniu zaliczki (lub pełnej kwoty) i kliknięciu „Dokonałem/am
              płatności”. Do tego czasu termin jest tylko zatrzymany dla Ciebie.
            </p>
          </div>
          <PaymentRequestPanel
            token={holdTokenValue}
            apiBase="hold"
            onClaimed={(claimResult) => {
              void applyBookingSuccess(claimResult);
            }}
          />
          {amountRemaining > 0 ? (
            <p className="text-center text-xs text-zinc-500">
              Pozostałe <strong>{formatPLNFromGrosze(amountRemaining)}</strong> zapłacisz na miejscu.
            </p>
          ) : null}
        </div>
      </BookingShell>
    );
  }

  if (confirmedAt) {
    return (
      <BookingShell>
        <div className="flex flex-col items-center gap-4 py-10 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100">
            <CheckCircle2 className="h-9 w-9 text-emerald-600" />
          </div>
          <h1 className="text-2xl font-semibold text-zinc-900">Wizyta zarezerwowana!</h1>
          <p className="max-w-md text-sm text-zinc-500">
            {displaySpecialistName} — {selectedService?.name}
            <br />
            {new Date(confirmedAt).toLocaleString("pl-PL", {
              weekday: "long",
              day: "2-digit",
              month: "long",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </p>
          <p className="max-w-md text-xs text-zinc-400">
            Potwierdzenie zostało zapisane w systemie kliniki. Skontaktujemy się, jeśli będą potrzebne
            dodatkowe informacje.
          </p>
          {consentTokenValue ? (
            <div className="w-full max-w-md text-left">
              <ProcedureConsentPanel token={consentTokenValue} />
            </div>
          ) : null}
          {amountDue > 0 ? (
            <p className="max-w-md rounded-xl bg-blue-50 px-4 py-3 text-xs text-blue-900">
              Płatność {formatPLNFromGrosze(amountDue)} zgłoszona
              {paymentReference ? (
                <>
                  {" "}
                  (tytuł <span className="font-mono font-semibold">{paymentReference}</span>)
                </>
              ) : null}
              . Gdy klinika zobaczy wpłatę, potwierdzi ją, a Ty dostaniesz powiadomienie.
              {amountRemaining > 0 ? (
                <>
                  {" "}
                  Pozostałe <strong>{formatPLNFromGrosze(amountRemaining)}</strong> zapłacisz na miejscu.
                </>
              ) : null}
            </p>
          ) : null}
          {loyaltyPointsUsed > 0 ? (
            <p
              className="max-w-md rounded-xl px-4 py-3 text-xs"
              style={{ backgroundColor: "#f5f3ff", color: "#6d28d9" }}
            >
              Wykorzystano <strong>{loyaltyPointsUsed} pkt</strong> lojalnościowych — rabat{" "}
              <strong>{formatPLNFromGrosze(loyaltyDiscountAmount)}</strong>.
            </p>
          ) : null}
          <InstallAppButton className="w-full max-w-md rounded-xl bg-violet-600 py-3 text-center text-sm font-semibold text-white transition active:scale-95">
            Zainstaluj aplikację na telefonie
          </InstallAppButton>
          {bookedAsLoggedIn ? (
            <div className="w-full max-w-md space-y-3">
              <p className="rounded-xl bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
                Wizyta została zapisana na Twoim koncie, {loggedInPatient?.name || "zalogowany kliencie"}.
              </p>
              <a
                href="/panel-klienta"
                className="block w-full rounded-xl bg-emerald-600 py-3 text-center text-sm font-semibold text-white transition hover:bg-emerald-700"
              >
                Przejdź do panelu klienta
              </a>
            </div>
          ) : accountCreated ? (
            <div className="w-full max-w-md space-y-3">
              <p className="rounded-xl bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
                Konto zostało założone na numer telefonu +48 {phone.trim()} i jesteś już zalogowana/y.
              </p>
              <a
                href="/panel-klienta"
                className="block w-full rounded-xl bg-emerald-600 py-3 text-center text-sm font-semibold text-white transition hover:bg-emerald-700"
              >
                Przejdź do panelu klienta
              </a>
            </div>
          ) : accountNotCreated ? (
            <div className="w-full max-w-md space-y-3">
              <p className="rounded-xl bg-zinc-50 px-4 py-3 text-xs text-zinc-500">
                Wizyta jest zapisana, ale nie udało się zalogować do nowego konta. Jeśli masz już konto w DerClinic,
                zaloguj się swoim dotychczasowym hasłem — wizyta będzie widoczna po połączeniu kart przez recepcję.
              </p>
              <Link
                href="/panel-klienta/logowanie"
                className="block w-full rounded-xl border border-emerald-600 py-3 text-center text-sm font-semibold text-emerald-700 transition hover:bg-emerald-50"
              >
                Zaloguj się do panelu klienta
              </Link>
            </div>
          ) : (
            <div className="w-full max-w-md space-y-3">
              <p className="rounded-xl bg-zinc-50 px-4 py-3 text-xs text-zinc-500">
                Rezerwowałaś/eś jako gość. Załóż konto, żeby mieć wgląd w historię wizyt i szybciej rezerwować
                kolejne.
              </p>
              <Link
                href="/panel-klienta/rejestracja"
                className="block w-full rounded-xl border border-emerald-600 py-3 text-center text-sm font-semibold text-emerald-700 transition hover:bg-emerald-50"
              >
                Zarejestruj się
              </Link>
            </div>
          )}
        </div>
      </BookingShell>
    );
  }

  if (error) {
    return (
      <BookingShell>
        <div className="py-10 text-center text-sm text-red-600">
          Nie udało się załadować formularza rezerwacji. Spróbuj odświeżyć stronę.
        </div>
      </BookingShell>
    );
  }

  const summaryItems = [
    {
      label: "Lokalizacja",
      value: locations.find((l) => l.id === locationId)?.name ?? null,
      onClick: locationId && locations.length > 1 ? () => goToStep(0) : undefined,
    },
    {
      label: "Zabieg",
      value: selectedService?.name ?? null,
      onClick: serviceId ? () => goToStep(1) : undefined,
    },
    {
      label: "Specjalista",
      value: isAnySpecialist ? (pickedSpecialist?.name ?? "Dowolny specjalista") : (selectedSpecialist?.name ?? null),
      onClick: specialistId ? () => goToStep(qualifyingSpecialists.length <= 1 ? 1 : 2) : undefined,
    },
    {
      label: "Termin",
      value: time ? `${formatDateLabel(date)}, ${time}` : null,
      onClick: time ? () => goToStep(3) : undefined,
    },
  ];

  return (
    <BookingShell wide bare>
      <HoneypotField />
      {/* minmax(0,1fr): kolumna może być węższa niż jej zawartość — bez tego jedna długa nazwa kategorii rozciąga całą stronę ponad ekran telefonu. */}
      <div className={"grid grid-cols-[minmax(0,1fr)] gap-6 md:grid-cols-[240px_minmax(0,1fr)] " + (step === 1 ? "xl:grid-cols-[240px_minmax(0,1fr)_440px]" : "")}>
        <div className="hidden self-start md:sticky md:top-8 md:flex md:flex-col md:gap-6">
          <SummarySidebar items={summaryItems} />
          <AccountSidebar loggedInPatient={loggedInPatient} />
        </div>
        <div className="min-w-0">
          <MobileSummaryBar items={summaryItems} />
          <div className="min-w-0 rounded-2xl border bg-white p-5 shadow-sm sm:p-8">
      <StepProgress step={step} />

      {isLoading ? (
        <div className="flex justify-center py-16 text-zinc-400">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : null}

      {!isLoading && step === 0 ? (
        <StepCard title="Wybierz lokalizację">
          <div className="grid gap-3 sm:grid-cols-2">
            {locations.map((loc) => (
              <OptionCard key={loc.id} selected={locationId === loc.id} onClick={() => selectLocation(loc.id)}>
                <div className="font-medium text-zinc-900">{loc.name}</div>
              </OptionCard>
            ))}
          </div>
        </StepCard>
      ) : null}

      {!isLoading && step === 1 ? (
        <StepCard title="Wybierz zabieg" onBack={locations.length > 1 ? () => goToStep(0) : undefined}>
          {/* Telefon: kategorie jako przycisk filtrów nad listą (panel boczny jest tylko na większych ekranach). */}
          <div className="mb-3 md:hidden">
            <button
              type="button"
              onClick={() => setMobileFiltersOpen((open) => !open)}
              aria-expanded={mobileFiltersOpen}
              className="flex w-full items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-white px-3 py-2.5 text-sm font-medium text-zinc-700"
            >
              <span className="flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4" />
                Filtry kategorii
                {excludedCategories.size > 0 ? (
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                    {allCategories.length - excludedCategories.size} z {allCategories.length}
                  </span>
                ) : null}
              </span>
              <ChevronDown className={"h-4 w-4 transition " + (mobileFiltersOpen ? "rotate-180" : "")} />
            </button>
            {mobileFiltersOpen ? (
              <div className="mt-2 rounded-xl border border-zinc-200 bg-white p-3">
                <CategoryFilterList
                  categories={allCategories}
                  excluded={excludedCategories}
                  onToggleAll={toggleAllCategories}
                  onToggleCategory={toggleCategory}
                />
              </div>
            ) : null}
          </div>
          <input
            value={serviceQuery}
            onChange={(e) => setServiceQuery(e.target.value)}
            placeholder="Szukaj zabiegu…"
            className="input mb-4"
          />
          <div className="max-h-[26rem] space-y-5 overflow-y-auto pr-1">
            {servicesByCategory.length === 0 ? (
              <div className="text-sm text-zinc-500">Brak zabiegów pasujących do wyszukiwania.</div>
            ) : null}
            {servicesByCategory.map(([category, items]) => (
              <div key={category}>
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">
                  {category}
                </div>
                <div className="grid gap-3">
                  {items.map((service) => (
                    <OptionCard
                      key={service.id}
                      selected={serviceId === service.id}
                      onClick={() => selectService(service.id)}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <div className="font-medium text-zinc-900">{service.name}</div>
                          <div className="text-xs text-zinc-500">{service.durationMin} min</div>
                        </div>
                        <div className="shrink-0 font-semibold text-emerald-700">
                          {formatPLNFromGrosze(service.price)}
                        </div>
                      </div>
                    </OptionCard>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </StepCard>
      ) : null}

      {!isLoading && step === 2 ? (
        <StepCard title="Wybierz specjalistę" onBack={() => goToStep(1)}>
          <button
            type="button"
            onClick={selectAnySpecialist}
            className="mb-4 flex w-full items-center gap-3 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-left text-sm transition hover:bg-emerald-100"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
              <Sparkles className="h-5 w-5" />
            </span>
            <span>
              <span className="block font-medium text-emerald-900">Dowolny specjalista</span>
              <span className="block text-xs text-emerald-700">Pokażemy najbliższy wolny termin</span>
            </span>
          </button>

          <div className="grid gap-3 sm:grid-cols-2">
            {qualifyingSpecialists.length === 0 ? (
              <div className="text-sm text-zinc-500 sm:col-span-2">
                Brak specjalistów wykonujących ten zabieg w wybranej lokalizacji.
              </div>
            ) : null}
            {qualifyingSpecialists.map((s) => (
              <OptionCard key={s.id} selected={specialistId === s.id} onClick={() => selectSpecialist(s.id)}>
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-100 text-sm font-semibold text-zinc-500">
                    {s.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={s.avatarUrl} alt={s.name} className="h-full w-full object-cover" />
                    ) : (
                      s.name.slice(0, 1)
                    )}
                  </div>
                  <div>
                    <div className="font-medium text-zinc-900">{s.name}</div>
                    {s.jobTitle ? <div className="text-xs text-zinc-500">{s.jobTitle}</div> : null}
                  </div>
                </div>
              </OptionCard>
            ))}
          </div>
        </StepCard>
      ) : null}

      {!isLoading && step === 3 ? (
        <StepCard
          title="Wybierz termin"
          onBack={() => goToStep(qualifyingSpecialists.length <= 1 ? 1 : 2)}
        >
          {/* Telefon: pasek 7 dni dostaje cały wiersz (inaczej dni są ~24 px i nachodzą na siebie), a strzałki i kalendarz trafiają pod niego. */}
          <div className="relative mb-4 flex flex-wrap items-center gap-2 sm:flex-nowrap">
            <button
              type="button"
              onClick={goPrevWeek}
              disabled={!canGoPrevWeek}
              aria-label="Poprzedni tydzień"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200 text-zinc-500 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-30"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <div className="order-first grid w-full min-w-0 grid-cols-7 gap-1 sm:order-none sm:w-auto sm:flex-1 sm:gap-2">
              {weekDays.map((value) => {
                const active = value === date;
                const beyondRange = value > maxDate;
                const noSlots = !beyondRange && dayHasSlots[value] === false;
                const disabled = beyondRange || noSlots;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => pickDate(value)}
                    disabled={disabled}
                    className={
                      "flex flex-col items-center rounded-xl border py-2 text-xs font-medium capitalize transition disabled:cursor-not-allowed " +
                      (active
                        ? "border-emerald-500 bg-emerald-600 text-white"
                        : noSlots
                          ? "border-zinc-200 bg-[repeating-linear-gradient(135deg,#f4f4f5,#f4f4f5_5px,#e4e4e7_5px,#e4e4e7_6px)] text-zinc-400"
                          : beyondRange
                            ? "border-zinc-200 text-zinc-600 opacity-30"
                            : "border-zinc-200 text-zinc-600 hover:bg-zinc-50")
                    }
                  >
                    <span className={active ? "text-emerald-50" : "text-zinc-400"}>{formatWeekdayShort(value)}</span>
                    <span className="text-base font-semibold">{dayOfMonth(value)}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={goNextWeek}
              disabled={!canGoNextWeek}
              aria-label="Następny tydzień"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200 text-zinc-500 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-30"
            >
              <ChevronRight className="h-4 w-4" />
            </button>

            <div className="relative ml-auto shrink-0 sm:ml-0" ref={calendarRef}>
              <button
                type="button"
                onClick={() => setCalendarOpen((open) => !open)}
                aria-label="Otwórz pełny kalendarz"
                className={
                  "flex h-9 w-9 items-center justify-center rounded-xl border transition " +
                  (calendarOpen
                    ? "border-emerald-500 bg-emerald-50 text-emerald-700"
                    : "border-zinc-200 text-zinc-500 hover:bg-zinc-50")
                }
              >
                <CalendarIcon className="h-4 w-4" />
              </button>

              {calendarOpen ? (
                <div className="absolute right-0 top-full z-50 mt-2 w-72 rounded-2xl border border-zinc-200 bg-white p-3 shadow-lg">
                  <div className="mb-2 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() =>
                        setCalendarMonth((m) => (m.month === 1 ? { year: m.year - 1, month: 12 } : { year: m.year, month: m.month - 1 }))
                      }
                      className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100"
                      aria-label="Poprzedni miesiąc"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <div className="text-sm font-medium capitalize text-zinc-900">
                      {monthLabel(calendarMonth.year, calendarMonth.month)}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setCalendarMonth((m) => (m.month === 12 ? { year: m.year + 1, month: 1 } : { year: m.year, month: m.month + 1 }))
                      }
                      className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100"
                      aria-label="Następny miesiąc"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-medium uppercase text-zinc-400">
                    {["Pon", "Wt", "Śr", "Czw", "Pt", "Sob", "Niedz"].map((d) => (
                      <div key={d}>{d}</div>
                    ))}
                  </div>
                  <div className="mt-1 grid grid-cols-7 gap-1">
                    {buildMonthGrid(calendarMonth.year, calendarMonth.month).map((cellValue, index) => {
                      if (!cellValue) return <div key={`empty-${index}`} />;
                      const disabled = cellValue < today || cellValue > maxDate;
                      const active = cellValue === date;
                      return (
                        <button
                          key={cellValue}
                          type="button"
                          disabled={disabled}
                          onClick={() => pickDateFromCalendar(cellValue)}
                          className={
                            "flex h-8 w-8 items-center justify-center rounded-lg text-xs font-medium transition disabled:cursor-not-allowed disabled:text-zinc-300 " +
                            (active
                              ? "bg-emerald-600 text-white"
                              : disabled
                                ? ""
                                : "text-zinc-700 hover:bg-emerald-50")
                          }
                        >
                          {dayOfMonth(cellValue)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          {loadingSlots ? (
            <div className="flex justify-center py-8 text-zinc-400">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : isAnySpecialist ? (
            multiSlots.length === 0 ? (
              <div className="rounded-xl border border-dashed p-6 text-center text-sm text-zinc-500">
                Brak wolnych terminów tego dnia u żadnego specjalisty. Wybierz inny dzień.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {multiSlots.map((slot) => (
                  <button
                    key={slot.time + slot.specialistId}
                    type="button"
                    onClick={() => selectMultiTime(slot)}
                    className={
                      "rounded-xl border px-3 py-2 text-left text-sm font-medium transition " +
                      (time === slot.time
                        ? "border-emerald-500 bg-emerald-600 text-white"
                        : "border-zinc-200 text-zinc-700 hover:border-emerald-300 hover:bg-emerald-50")
                    }
                  >
                    <div>{slot.time}</div>
                    <div
                      className={
                        "text-[11px] font-normal " + (time === slot.time ? "text-emerald-50" : "text-zinc-400")
                      }
                    >
                      {slot.specialistName}
                    </div>
                  </button>
                ))}
              </div>
            )
          ) : singleSlots.length === 0 ? (
            <div className="rounded-xl border border-dashed p-6 text-center text-sm text-zinc-500">
              Brak wolnych terminów tego dnia. Wybierz inny dzień.
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
              {singleSlots.map((slot) => (
                <button
                  key={slot}
                  type="button"
                  onClick={() => selectSingleTime(slot)}
                  className={
                    "rounded-xl border px-2 py-2.5 text-sm font-medium transition " +
                    (time === slot
                      ? "border-emerald-500 bg-emerald-600 text-white"
                      : "border-zinc-200 text-zinc-700 hover:border-emerald-300 hover:bg-emerald-50")
                  }
                >
                  {slot}
                </button>
              ))}
            </div>
          )}
        </StepCard>
      ) : null}

      {!isLoading && step === 4 ? (
        <StepCard title="Dane kontaktowe" onBack={() => goToStep(3)}>
          <div className="mb-4 rounded-xl bg-zinc-50 p-3 text-sm">
            <div className="font-medium text-zinc-900">{selectedService?.name}</div>
            <div className="text-zinc-500">
              {displaySpecialistName} • {formatDateLabel(date)}, {time}
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              {pointsToRedeem > 0 ? (
                <span className="text-xs text-zinc-400 line-through">
                  {formatPLNFromGrosze(selectedService?.price ?? null)}
                </span>
              ) : null}
              <span className="font-semibold text-emerald-700">
                {formatPLNFromGrosze(
                  pointsToRedeem > 0
                    ? Math.max(0, (selectedService?.price ?? 0) - discountForPoints(pointsToRedeem))
                    : (selectedService?.price ?? null),
                )}
              </span>
            </div>
          </div>

          {loggedInPatient && (loggedInPatient.loyaltyPoints ?? 0) > 0 && selectedService?.price ? (
            <div className="mb-4 rounded-xl border p-3.5" style={{ borderColor: "#ddd6fe", backgroundColor: "#f5f3ff" }}>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm font-semibold" style={{ color: "#6d28d9" }}>
                  Punkty lojalnościowe
                </span>
                <span className="text-xs" style={{ color: "#7c3aed" }}>
                  Masz {loggedInPatient.loyaltyPoints} pkt
                </span>
              </div>
              {(() => {
                const maxPoints = maxRedeemablePoints(loggedInPatient.loyaltyPoints ?? 0, selectedService?.price ?? 0);
                if (maxPoints <= 0) return null;
                return (
                  <>
                    <input
                      type="range"
                      min={0}
                      max={maxPoints}
                      step={1}
                      value={Math.min(pointsToRedeem, maxPoints)}
                      onChange={(e) => setPointsToRedeem(Number(e.target.value))}
                      className="w-full accent-violet-600"
                    />
                    <div className="mt-1.5 flex items-center justify-between text-xs" style={{ color: "#6d28d9" }}>
                      <span>
                        Wykorzystasz: <strong>{pointsToRedeem} pkt</strong>
                      </span>
                      <span>
                        Rabat: <strong>-{formatPLNFromGrosze(discountForPoints(pointsToRedeem))}</strong>
                      </span>
                    </div>
                  </>
                );
              })()}
            </div>
          ) : null}

          {loggedInPatient ? (
            <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5">
              <div>
                <div className="text-sm font-semibold text-emerald-900">Zalogowano jako {loggedInPatient.name}</div>
                <div className="text-xs text-emerald-700">Ta wizyta zostanie zapisana na Twoim koncie.</div>
              </div>
              <button
                type="button"
                onClick={logoutInline}
                className="shrink-0 text-xs font-medium text-emerald-700 underline hover:no-underline"
              >
                To nie ja
              </button>
            </div>
          ) : (
            <>
              <GoogleLoginButton returnTo={googleReturnTo} />
              <FacebookLoginButton returnTo={googleReturnTo} className="mt-2.5" />
              {googleError ? <div className="mt-2 text-xs text-red-600">{googleError}</div> : null}
              <GoogleLoginDivider />
              <div className="mb-2 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAccountMode("guest")}
                  className={
                    "rounded-xl border px-3 py-2.5 text-left text-sm transition " +
                    (accountMode === "guest"
                      ? "border-emerald-500 bg-emerald-50"
                      : "border-zinc-200 hover:bg-zinc-50")
                  }
                >
                  <div className="font-medium text-zinc-900">Kontynuuj jako gość</div>
                  <div className="text-xs text-zinc-500">Bez zakładania konta</div>
                </button>
                <button
                  type="button"
                  onClick={() => setAccountMode("register")}
                  className={
                    "rounded-xl border px-3 py-2.5 text-left text-sm transition " +
                    (accountMode === "register"
                      ? "border-emerald-500 bg-emerald-50"
                      : "border-zinc-200 hover:bg-zinc-50")
                  }
                >
                  <div className="font-medium text-zinc-900">Zarejestruj się</div>
                  <div className="text-xs text-zinc-500">Załóż konto z hasłem</div>
                </button>
              </div>

              <div className="mb-4 text-right">
                <button
                  type="button"
                  onClick={() => setShowInlineLogin((v) => !v)}
                  className="text-xs font-medium text-emerald-700 hover:underline"
                >
                  Masz już konto? Zaloguj się
                </button>
              </div>

              {showInlineLogin ? (
                <div className="mb-4 rounded-xl border border-zinc-200 bg-white p-3.5">
                  <div className="mb-3 flex items-center justify-between">
                    <div className="text-sm font-semibold text-zinc-900">Zaloguj się do istniejącego konta</div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowInlineLogin(false);
                        setLoginError("");
                      }}
                      className="text-zinc-400 transition hover:text-zinc-600"
                      aria-label="Zamknij"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Telefon">
                      <div className="input phone-input-group">
                        <span className="shrink-0 text-sm text-zinc-500">+48</span>
                        <input
                          className="w-full border-0 bg-transparent p-0 text-sm outline-none"
                          autoComplete="tel-national"
                          inputMode="numeric"
                          value={loginPhone}
                          onChange={(e) => setLoginPhone(sanitizePhoneInput(e.target.value))}
                          placeholder="600 000 000"
                        />
                      </div>
                    </Field>
                    <Field label="Hasło">
                      <input
                        className="input"
                        type="password"
                        autoComplete="current-password"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                      />
                    </Field>
                  </div>
                  <div className="mt-1.5 text-right">
                    <Link href="/panel-klienta/zapomniane-haslo" className="text-xs font-medium text-emerald-700 hover:underline">
                      Zapomniałeś hasła?
                    </Link>
                  </div>
                  {loginError ? <div className="mt-2 text-xs text-red-600">{loginError}</div> : null}
                  <button
                    type="button"
                    onClick={submitInlineLogin}
                    disabled={loginSubmitting}
                    className="mt-3 w-full rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60"
                  >
                    {loginSubmitting ? "Logowanie…" : "Zaloguj się i kontynuuj rezerwację"}
                  </button>
                </div>
              ) : null}

              {accountMode === "register" ? (
                <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5">
                  <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-emerald-900">
                    <Sparkles className="h-4 w-4" /> Korzyści konta w DerClinic
                  </div>
                  <ul className="space-y-1.5 text-xs text-emerald-800">
                    <li className="flex items-start gap-2">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>Punkty za każdą wizytę i zakup — wymienisz je na kolejne zabiegi</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>Szybsza rezerwacja i pełna historia wizyt bez podawania danych za każdym razem</span>
                    </li>
                  </ul>
                </div>
              ) : null}
            </>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Imię *">
              <input
                className="input"
                autoComplete="given-name"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
              />
            </Field>
            <Field label="Nazwisko *">
              <input
                className="input"
                autoComplete="family-name"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
              />
            </Field>
            <Field label="Telefon *">
              <div className="input phone-input-group">
                <span className="shrink-0 text-sm text-zinc-500">+48</span>
                <input
                  className="w-full border-0 bg-transparent p-0 text-sm outline-none"
                  autoComplete="tel-national"
                  inputMode="numeric"
                  value={phone}
                  onChange={(e) => setPhone(sanitizePhoneInput(e.target.value))}
                  placeholder="600 000 000"
                />
              </div>
            </Field>
            <Field label="E-mail *">
              <input
                className="input"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
            {accountMode === "register" && !loggedInPatient ? (
              <>
                <Field label="Hasło *">
                  <input
                    className="input"
                    type="password"
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={PASSWORD_REQUIREMENTS_HINT}
                  />
                </Field>
                <Field label="Powtórz hasło *">
                  <input
                    className="input"
                    type="password"
                    autoComplete="new-password"
                    value={passwordConfirm}
                    onChange={(e) => setPasswordConfirm(e.target.value)}
                  />
                </Field>
              </>
            ) : null}
            <div className="sm:col-span-2">
              <Field label="Uwagi dla specjalisty (opcjonalnie)">
                <textarea
                  className="input min-h-20 resize-y"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <label className="flex items-start gap-2.5 text-xs text-zinc-600">
                <input
                  type="checkbox"
                  checked={imageConsent}
                  onChange={(e) => setImageConsent(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-zinc-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span>
                  Wyrażam zgodę na wykonanie i wykorzystanie dokumentacji fotograficznej (zdjęcia przed/po) tej
                  wizyty w moim panelu klienta oraz w mediach społecznościowych i materiałach promocyjnych kliniki
                  DerClinic. Zgoda jest opcjonalna i dotyczy wyłącznie tej rezerwacji.
                </span>
              </label>
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-zinc-200 bg-white p-3.5">
            <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-zinc-800">
              <input
                type="checkbox"
                checked={wantsInvoice}
                onChange={(e) => setWantsInvoice(e.target.checked)}
                className="h-4 w-4 shrink-0 rounded border-zinc-300 text-emerald-600 focus:ring-emerald-500"
              />
              Chcę otrzymać fakturę
            </label>
            {wantsInvoice ? (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label="NIP *">
                  <input
                    className="input"
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="np. 5252955037"
                    value={invoiceNip}
                    onChange={(e) => setInvoiceNip(e.target.value)}
                  />
                  {invoiceNip.trim() && !normalizeNip(invoiceNip) ? (
                    <span className="text-xs text-red-600">Nieprawidłowy NIP</span>
                  ) : null}
                </Field>
                <Field label="Nazwa firmy *">
                  <input
                    className="input"
                    autoComplete="organization"
                    value={invoiceCompanyName}
                    onChange={(e) => setInvoiceCompanyName(e.target.value)}
                  />
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Adres firmy (opcjonalnie)">
                    <input
                      className="input"
                      autoComplete="street-address"
                      placeholder="ulica, kod pocztowy, miasto"
                      value={invoiceAddress}
                      onChange={(e) => setInvoiceAddress(e.target.value)}
                    />
                  </Field>
                </div>
              </div>
            ) : null}
          </div>

          {selectedService?.price ? (
            <div className="mb-4 mt-4 rounded-xl border border-zinc-200 bg-zinc-50 p-3.5">
              <div className="mb-2 text-sm font-semibold text-zinc-900">Płatność przy rezerwacji</div>
              {mustPayFullNow ? (
                <p className="mb-2 text-xs text-zinc-500">
                  Ta usługa (powyżej 2000 zł) wymaga pełnej przedpłaty przy rezerwacji online.
                </p>
              ) : (
                <div className="mb-2 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPaymentChoice("DEPOSIT_10")}
                    className={
                      "rounded-xl border px-3 py-2.5 text-left text-sm transition " +
                      (paymentChoice === "DEPOSIT_10" ? "border-emerald-500 bg-emerald-50" : "border-zinc-200 bg-white hover:bg-zinc-50")
                    }
                  >
                    <div className="font-medium text-zinc-900">Zaliczka 10%</div>
                    <div className="text-xs text-zinc-500">{formatPLNFromGrosze(depositAmountGrosze(amountOwedGrosze))}</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentChoice("FULL")}
                    className={
                      "rounded-xl border px-3 py-2.5 text-left text-sm transition " +
                      (paymentChoice === "FULL" ? "border-emerald-500 bg-emerald-50" : "border-zinc-200 bg-white hover:bg-zinc-50")
                    }
                  >
                    <div className="font-medium text-zinc-900">Pełna płatność</div>
                    <div className="text-xs text-zinc-500">{formatPLNFromGrosze(amountOwedGrosze)}</div>
                  </button>
                </div>
              )}
              <div className="flex items-center justify-between border-t border-zinc-200 pt-2 text-sm">
                <span className="text-zinc-600">Do zapłaty teraz</span>
                <span className="font-semibold text-emerald-700">{formatPLNFromGrosze(paymentDue.amountDueGrosze)}</span>
              </div>
              <p className="mt-2 text-[11px] text-zinc-400">
                Po rezerwacji wybierzesz metodę płatności (BLIK lub przelew) i opłacisz zaliczkę. Płatność jest
                uznana po potwierdzeniu przez klinikę.
              </p>
            </div>
          ) : null}

          <div className="mt-4 flex items-start gap-3 rounded-xl border-2 border-amber-400 bg-amber-50 p-3.5 text-xs text-amber-950">
            <span className="text-lg leading-none">⚠</span>
            <div>
              <div className="text-sm font-bold">Wymagana zgoda na zabieg</div>
              Po rezerwacji pobierzesz zgodę na zabieg i podpiszesz ją elektronicznie (np. podpisem zaufanym), a
              następnie wgrasz do systemu. Masz na to czas do chwili rozpoczęcia zabiegu (np. do piątku do 12:00).{" "}
              <strong className="text-red-700">
                Niepodpisanie zgody skutkuje anulowaniem rezerwacji i utratą zaliczki.
              </strong>
            </div>
          </div>

          <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 text-xs text-zinc-700">
            <input
              type="checkbox"
              checked={termsAccepted}
              onChange={(e) => setTermsAccepted(e.target.checked)}
              required
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-zinc-300 text-emerald-600 focus:ring-emerald-500"
            />
            <span>
              Zapoznałam/em się z <LegalLink href={TERMS_URL}>regulaminem</LegalLink> rezerwacji wizyt oraz{" "}
              <LegalLink href={PRIVACY_URL}>polityką prywatności</LegalLink> DerClinic i je akceptuję.{" "}
              <span className="font-medium text-zinc-900">(wymagane)</span>
            </span>
          </label>

          {blockedPhone !== null ? (
            <div className="mt-3 rounded-xl border border-violet-200 bg-violet-50 p-4 text-sm text-zinc-800 dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-zinc-100">
              <div className="font-semibold">Rezerwacja telefoniczna</div>
              <p className="mt-1">
                W celu umówienia kolejnej wizyty prosimy o bezpośredni kontakt z recepcją DerClinic. Pomożemy Ci znaleźć dogodny termin.
              </p>
              <a
                href={`tel:+48${blockedPhone.replace(/\D/g, "").replace(/^48/, "")}`}
                className="mt-3 inline-flex items-center rounded-xl bg-violet-600 px-4 py-2 font-semibold text-white hover:bg-violet-700"
              >
                Zadzwoń do recepcji · {blockedPhone}
              </a>
            </div>
          ) : null}
          {submitError ? <div className="mt-3 text-sm text-red-600">{submitError}</div> : null}

          <button
            type="button"
            onClick={submitBooking}
            disabled={submitting || !termsAccepted}
            className="mt-5 w-full rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60"
          >
            {submitting
              ? "Zapisywanie…"
              : selectedService?.price
                ? `Zarezerwuj i przejdź do płatności (${formatPLNFromGrosze(paymentDue.amountDueGrosze)})`
                : "Potwierdź rezerwację"}
          </button>
        </StepCard>
      ) : null}

      <style jsx global>{`
        /*
         * Widget rezerwacji jest publiczną stroną i ma zawsze wyglądać
         * tak samo, niezależnie od ciemnego motywu systemu/przeglądarki
         * odwiedzającego. Bez poniższej deklaracji część przeglądarek
         * (np. wymuszony "ciemny motyw stron" w Chrome) sama przemalowuje
         * niestylowane elementy (pola formularzy, domyślny kolor tekstu)
         * na biały tekst na białym tle, co robi stronę nieczytelną.
         */
        html,
        body {
          color-scheme: light only;
        }
        .input {
          width: 100%;
          border-radius: 0.75rem;
          border: 1px solid #e4e4e7;
          padding: 0.6rem 0.75rem;
          font-size: 0.875rem;
          outline: none;
          background-color: #ffffff;
          color: #18181b;
        }
        .input::placeholder {
          color: #a1a1aa;
        }
        .input:focus {
          border-color: #7C3AED;
          box-shadow: 0 0 0 2px rgba(124, 58, 237, 0.15);
        }
        .phone-input-group {
          display: flex;
          align-items: center;
          gap: 0.5rem;
        }
        .phone-input-group:focus-within {
          border-color: #7C3AED;
          box-shadow: 0 0 0 2px rgba(124, 58, 237, 0.15);
        }
      `}</style>
          </div>
        </div>

        {step === 1 ? (
          <CategoryFilterSidebar
            categories={allCategories}
            excluded={excludedCategories}
            onToggleAll={toggleAllCategories}
            onToggleCategory={toggleCategory}
          />
        ) : null}
      </div>
    </BookingShell>
  );
}

// Struktura menu i danych kontaktowych odzwierciedla stronę główną
// https://derclinic.pl/ — trzymana jest tu jako stałe dane, bo widget
// rezerwacji to osobna aplikacja (Next.js) bez dostępu do treści WordPressa.
const SITE_URL = "https://derclinic.pl";
const SITE_NAV: { label: string; href: string; children?: { label: string; href: string }[] }[] = [
  {
    label: "O klinice",
    href: `${SITE_URL}/o-klinice/`,
    children: [
      { label: "O nas", href: `${SITE_URL}/o-nas/` },
      { label: "Galeria", href: `${SITE_URL}/o-klinice/galeria/` },
      { label: "Zespół", href: `${SITE_URL}/o-klinice/zespol/` },
      { label: "Opinie", href: `${SITE_URL}/o-klinice/opinie/` },
      { label: "Media o nas", href: `${SITE_URL}/media-o-nas/` },
      { label: "Blog", href: `${SITE_URL}/category/blog/` },
      { label: "Praca", href: `${SITE_URL}/o-klinice/praca/` },
    ],
  },
  {
    label: "Usługi",
    href: `${SITE_URL}/uslugi/`,
    children: [
      { label: "Medycyna estetyczna", href: `${SITE_URL}/medycyna-estetyczna/` },
      { label: "Dermatologia", href: `${SITE_URL}/dermatologia/` },
      { label: "Kosmetologia estetyczna", href: `${SITE_URL}/kosmetologia-estetyczna/` },
      { label: "Ginekologia", href: `${SITE_URL}/ginekologia/` },
      { label: "Chirurgia plastyczna", href: `${SITE_URL}/chirurgia-plastyczna/` },
      { label: "Chirurgia naczyniowa", href: `${SITE_URL}/chirurgia-naczyniowa/` },
      { label: "Badania USG", href: `${SITE_URL}/badania-usg/` },
      { label: "Centrum leczenia ran", href: `${SITE_URL}/centrum-leczenia-ran/` },
      { label: "Leczenie otyłości", href: `${SITE_URL}/leczenie-otylosci/` },
      { label: "DerClinic Metabolic", href: `${SITE_URL}/derclinic-metabolic/` },
    ],
  },
  { label: "Cennik", href: `${SITE_URL}/cennik/` },
  { label: "Twój problem", href: `${SITE_URL}/tp/` },
  { label: "Szkolenia", href: `${SITE_URL}/szkolenia/` },
  { label: "Academic Review", href: `${SITE_URL}/academic-review/` },
  { label: "Kariera", href: `${SITE_URL}/kariera/` },
  { label: "Kontakt", href: `${SITE_URL}/kontakt/` },
];

const POPULAR_TREATMENTS: { label: string; href: string }[] = [
  { label: "Powiększanie i modelowanie ust", href: `${SITE_URL}/medycyna-estetyczna/kwas-hialuronowy/powiekszanie-i-modelowanie-ust/` },
  { label: "Wypełnianie zmarszczek", href: `${SITE_URL}/medycyna-estetyczna/kwas-hialuronowy/wypelnianie-zmarszczek/` },
  { label: "Mezobotoks", href: `${SITE_URL}/medycyna-estetyczna/toksyna-botulinowa/mezobotoks/` },
  { label: "Osocze bogatopłytkowe PRP", href: `${SITE_URL}/medycyna-estetyczna/osocze-bogatoplytkowe/osocze-prp/` },
  { label: "Mezoterapia igłowa", href: `${SITE_URL}/medycyna-estetyczna/mezoterapia/mezoterapia-iglowa-autorskimi-koktajlami/` },
  { label: "Lipoliza iniekcyjna", href: `${SITE_URL}/medycyna-estetyczna/mezoterapia/mezoterapia-iniekcyjna-lipoliza-intralipoterapia/` },
  { label: "Hialuronidaza iniekcyjna", href: `${SITE_URL}/medycyna-estetyczna/hialuronidaza/hialuronidaza-iniekcyjna/` },
  { label: "Usuwanie zmian skórnych", href: `${SITE_URL}/dermatologia/usuwanie-zmian-skornych/` },
  { label: "Usuwanie włókniaków, tłuszczaków i kaszaków", href: `${SITE_URL}/dermatologia/usuwanie-wlokniakow-tluszczakow-i-kaszakow/` },
  { label: "ICOONE laserowe modelowanie sylwetki", href: `${SITE_URL}/kosmetologia-estetyczna/icoonelaser-modelowanie-sylwetki/` },
  { label: "Oczyszczanie twarzy – mikrodermabrazja wodna", href: `${SITE_URL}/kosmetologia-estetyczna/hydrafacial/` },
  { label: "Mezoterapia stymulująca – mikroigłowa", href: `${SITE_URL}/kosmetologia-estetyczna/dermapen-4-0-mezoterapia-mikroiglowa/` },
  { label: "Leczenie nadpotliwości pach/dłoni/stóp", href: `${SITE_URL}/medycyna-estetyczna/toksyna-botulinowa/leczenie-nadpotliwosci-pach-dloni-stop/` },
  { label: "Leczenie bruksizmu botoksem", href: `${SITE_URL}/medycyna-estetyczna/toksyna-botulinowa/leczenie-bruksizmu/` },
  { label: "Blefaroplastyka – plastyka powiek", href: `${SITE_URL}/medycyna-estetyczna/blefaroplastyka-powiek-gornych/` },
  { label: "Korekta uśmiechu dziąsłowego", href: `${SITE_URL}/medycyna-estetyczna/toksyna-botulinowa/terapia-usmiechu-dziaslowego/` },
  { label: "Kwas hialuronowy", href: `${SITE_URL}/medycyna-estetyczna/kwas-hialuronowy/` },
  { label: "Toksyna botulinowa / botoks", href: `${SITE_URL}/medycyna-estetyczna/toksyna-botulinowa/` },
];

const PARTNER_BRANDS = ["Hydrafacial", "iCoone Laser", "Jalupro", "PRO XN", "MEDIDERMA", "MedEstelle"]; // eslint-disable-line @typescript-eslint/no-unused-vars -- zachowane na wypadek przywrócenia sekcji "Partnerzy" w stopce

const CONTACT = {
  email: "kontakt@derclinic.pl",
  phone: "+48 570 070 750",
  phoneHref: "tel:+48570070750",
  address: "ul. Jana Kilińskiego 11, lok. 47, Grodzisk Mazowiecki koło Warszawy",
  mapHref: "https://goo.gl/maps/KhFEWv2xRsGtLVQm8",
  booksyHref: "https://booksy.com/pl-pl/124865_derclinic_medycyna-estetyczna_4424_grodzisk-mazowiecki",
  instagramHref: "https://www.instagram.com/der_clinic/",
  facebookHref: "https://www.facebook.com/people/DerClinic/100077195193118/",
};

function SiteHeader() {
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [openMobileSection, setOpenMobileSection] = React.useState<string | null>(null);
  // Fioletowy akcent marki DerClinic (identyczny z nagłówkiem na derclinic.pl),
  // używany tylko w tym nagłówku — reszta widgetu rezerwacji zostaje zielona.
  const BRAND = "#6669AC";

  return (
    <header
      className={`${headerFont.className} sticky top-0 z-40 overflow-visible rounded-b-[15px] bg-white`}
      style={{ boxShadow: "0 4px 4px rgba(0,0,0,0.1)" }}
    >
      <div className="relative mx-auto w-full max-w-[1600px] px-4 sm:px-6 lg:px-16 xl:px-[100px]">
        {/* Górny pasek: język + ikony kontaktu/social — jedna linijka, wyrównana do prawej, jak na derclinic.pl */}
        <div className="flex items-center justify-end gap-4 pt-2.5 sm:gap-5" style={{ color: BRAND }}>
          <span className="hidden items-center gap-1.5 text-[13px] tracking-normal sm:flex">
            <span>PL</span>
            <span className="text-zinc-300">|</span>
            <span className="text-zinc-400">EN</span>
          </span>
          <a href={CONTACT.phoneHref} aria-label="Zadzwoń" className="transition hover:opacity-70">
            <Phone className="h-[22px] w-[22px]" strokeWidth={1.75} />
          </a>
          <a href={CONTACT.mapHref} target="_blank" rel="noreferrer" aria-label="Mapa dojazdu" className="hidden transition hover:opacity-70 sm:block">
            <MapPin className="h-[22px] w-[22px]" strokeWidth={1.75} />
          </a>
          <a href={CONTACT.booksyHref} target="_blank" rel="noreferrer" aria-label="Booksy" className="hidden transition hover:opacity-70 sm:block">
            <img src="https://derclinic.pl/wp-content/themes/derclinic/images/booksy_purple.webp" alt="Booksy" className="h-[22px] w-[22px]" />
          </a>
          <a href={CONTACT.instagramHref} target="_blank" rel="noreferrer" aria-label="Instagram" className="transition hover:opacity-70">
            <Instagram className="h-[22px] w-[22px]" strokeWidth={1.75} />
          </a>
          <a href={CONTACT.facebookHref} target="_blank" rel="noreferrer" aria-label="Facebook" className="transition hover:opacity-70">
            <Facebook className="h-[22px] w-[22px]" strokeWidth={1.75} />
          </a>
        </div>

        {/* Główny wiersz: okrągłe logo (nachodzące na dół nagłówka, jak w oryginale) + nawigacja + CTA */}
        <div className="flex items-center justify-between gap-6 pb-2.5 pt-1.5">
          <a href={SITE_URL} className="relative z-10 shrink-0">
            <span
              className="-mb-8 flex h-24 w-24 items-center justify-center overflow-hidden rounded-full border-[3px] bg-white sm:-mb-9 sm:h-28 sm:w-28 lg:-mb-10 lg:h-32 lg:w-32"
              style={{ borderColor: BRAND, boxShadow: "0 4px 10px rgba(0,0,0,0.18)" }}
            >
              <Image
                src="/derclinic-logo.webp"
                alt="DerClinic"
                width={128}
                height={128}
                priority
                className="h-full w-full object-contain p-1.5"
              />
            </span>
          </a>

          <div className="flex flex-1 items-center justify-end gap-6">
            <nav className="hidden items-center lg:flex">
              {SITE_NAV.map((item) =>
                item.children ? (
                  <div key={item.label} className="group relative">
                    <a
                      href={item.href}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-1 px-2.5 py-2 text-base font-normal text-zinc-800 transition-colors duration-200 hover:text-[#6669AC]"
                    >
                      {item.label}
                      <ChevronDown className="h-3.5 w-3.5 transition-transform duration-200 group-hover:rotate-180" />
                    </a>
                    <div className="invisible absolute left-0 top-full z-50 min-w-[240px] -translate-y-1 rounded-xl border border-zinc-100 bg-white p-2 opacity-0 shadow-lg transition-all duration-200 ease-out group-hover:visible group-hover:translate-y-0 group-hover:opacity-100">
                      {item.children.map((sub) => (
                        <a
                          key={sub.label}
                          href={sub.href}
                          target="_blank"
                          rel="noreferrer"
                          className="block rounded-lg px-3 py-2 text-sm text-zinc-600 transition-colors duration-150 hover:bg-zinc-50 hover:text-[#6669AC]"
                        >
                          {sub.label}
                        </a>
                      ))}
                    </div>
                  </div>
                ) : (
                  <a
                    key={item.label}
                    href={item.href}
                    target="_blank"
                    rel="noreferrer"
                    className="px-2.5 py-2 text-base font-normal text-zinc-800 transition-colors duration-200 hover:text-[#6669AC]"
                  >
                    {item.label}
                  </a>
                ),
              )}
            </nav>

            <a
              href={SITE_URL}
              className="hidden shrink-0 rounded-full px-6 py-2.5 text-[15px] font-semibold text-white shadow-sm transition hover:opacity-90 sm:block"
              style={{ backgroundColor: BRAND }}
            >
              Umów wizytę
            </a>
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-200 text-zinc-600 lg:hidden"
              aria-label={mobileOpen ? "Zamknij menu" : "Otwórz menu"}
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Menu mobilne */}
      {mobileOpen ? (
        <div className="border-t bg-white px-4 py-3 lg:hidden">
          <nav className="flex flex-col">
            {SITE_NAV.map((item) =>
              item.children ? (
                <div key={item.label} className="border-b border-zinc-100 py-1">
                  <button
                    type="button"
                    onClick={() => setOpenMobileSection((current) => (current === item.label ? null : item.label))}
                    className="flex w-full items-center justify-between py-2 text-sm font-medium text-zinc-800"
                  >
                    {item.label}
                    <ChevronDown className={"h-4 w-4 transition-transform duration-200 " + (openMobileSection === item.label ? "rotate-180" : "")} />
                  </button>
                  <div
                    className={
                      "grid overflow-hidden pl-3 transition-all duration-200 ease-out " +
                      (openMobileSection === item.label ? "grid-rows-[1fr] pb-2 opacity-100" : "grid-rows-[0fr] opacity-0")
                    }
                  >
                    <div className="min-h-0">
                      {item.children.map((sub) => (
                        <a key={sub.label} href={sub.href} target="_blank" rel="noreferrer" className="block py-1.5 text-sm text-zinc-600">
                          {sub.label}
                        </a>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <a
                  key={item.label}
                  href={item.href}
                  target="_blank"
                  rel="noreferrer"
                  className="border-b border-zinc-100 py-2.5 text-sm font-medium text-zinc-800"
                >
                  {item.label}
                </a>
              ),
            )}
            <a href={CONTACT.phoneHref} className="flex items-center gap-2 py-3 text-sm text-zinc-600">
              <Phone className="h-4 w-4" /> {CONTACT.phone}
            </a>
          </nav>
        </div>
      ) : null}
    </header>
  );
}

function SiteFooter() {
  return (
    <footer className="mt-10 text-white" style={{ backgroundColor: "#6669AC" }}>
      <div className="mx-auto max-w-6xl px-4 py-10">
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Image src="/derclinic-logo.webp" alt="DerClinic" width={140} height={35} className="mb-4 brightness-0 invert" />
            <div className="space-y-2 text-sm text-white/90">
              <a href={`mailto:${CONTACT.email}`} className="flex items-center gap-2 hover:text-white">
                <Mail className="h-4 w-4 shrink-0" /> {CONTACT.email}
              </a>
              <a href={CONTACT.phoneHref} className="flex items-center gap-2 hover:text-white">
                <Phone className="h-4 w-4 shrink-0" /> {CONTACT.phone}
              </a>
              <a href={CONTACT.mapHref} target="_blank" rel="noreferrer" className="flex items-start gap-2 hover:text-white">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0" /> <span>{CONTACT.address}</span>
              </a>
            </div>
            <div className="mt-4 flex items-center gap-3">
              <a href={CONTACT.instagramHref} target="_blank" rel="noreferrer" aria-label="Instagram" className="text-white/80 hover:text-white">
                <Instagram className="h-4 w-4" />
              </a>
              <a href={CONTACT.facebookHref} target="_blank" rel="noreferrer" aria-label="Facebook" className="text-white/80 hover:text-white">
                <Facebook className="h-4 w-4" />
              </a>
            </div>
          </div>

          <div>
            <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-white/60">Menu</div>
            <ul className="space-y-2 text-sm text-white/90">
              {SITE_NAV.map((item) => (
                <li key={item.label}>
                  <a href={item.href} target="_blank" rel="noreferrer" className="hover:text-white">
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-white/60">Popularne zabiegi</div>
            <ul className="space-y-2 text-sm text-white/90">
              {POPULAR_TREATMENTS.map((item) => (
                <li key={item.label}>
                  <a href={item.href} target="_blank" rel="noreferrer" className="hover:text-white">
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-white/60">Dokumenty</div>
            <ul className="space-y-2 text-sm text-white/90">
              <li>
                <a href={`${SITE_URL}/regulamin/`} target="_blank" rel="noreferrer" className="hover:text-white">
                  Regulamin
                </a>
              </li>
              <li>
                <a href={`${SITE_URL}/polityka-prywatnosci/`} target="_blank" rel="noreferrer" className="hover:text-white">
                  Polityka prywatności
                </a>
              </li>
              <li>
                <a href={`${SITE_URL}/mapa-strony/`} target="_blank" rel="noreferrer" className="hover:text-white">
                  Mapa strony
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 border-t border-white/20 pt-6 text-center text-xs text-white/70">
          © {new Date().getFullYear()} DerClinic Klinika Medycyny Estetycznej. Wszelkie prawa zastrzeżone.
        </div>
      </div>
    </footer>
  );
}

function BookingShell({
  children,
  wide = false,
  bare = false,
}: {
  children: React.ReactNode;
  wide?: boolean;
  bare?: boolean;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-zinc-50">
      <SiteHeader />
      <main className={"mx-auto w-full flex-1 px-4 pb-8 pt-6 sm:pt-7 " + (wide ? "max-w-7xl" : "max-w-4xl")}>
        {bare ? children : <div className="rounded-2xl border bg-white p-5 shadow-sm sm:p-8">{children}</div>}
      </main>
      <SiteFooter />
    </div>
  );
}

function StepCard({
  title,
  onBack,
  children,
}: {
  title: string;
  onBack?: () => void;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="mb-4 flex items-center gap-2">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100"
            aria-label="Wstecz"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        ) : null}
        <h2 className="text-lg font-semibold text-zinc-900">{title}</h2>
      </div>
      {children}
    </div>
  );
}

type SummaryItem = { label: string; value: string | null; onClick?: () => void };

function SummarySidebar({ items }: { items: SummaryItem[] }) {
  return (
    <div className="rounded-2xl border bg-white p-4 shadow-sm">
      <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-zinc-400">Twój wybór</div>
      <div className="space-y-3">
        {items.map((item) => (
          <SummaryRow key={item.label} {...item} />
        ))}
      </div>
    </div>
  );
}

function AccountSidebar({ loggedInPatient }: { loggedInPatient: { id: string; name: string } | null }) {
  if (loggedInPatient) {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 shadow-sm">
        <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-emerald-700">Twoje konto</div>
        <div className="mb-3 text-sm font-medium text-emerald-900">Zalogowano jako {loggedInPatient.name}</div>
        <a
          href="/panel-klienta"
          className="block w-full rounded-xl bg-emerald-600 py-2 text-center text-sm font-semibold text-white transition hover:bg-emerald-700"
        >
          Panel klienta
        </a>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border bg-white p-4 shadow-sm">
      <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-400">Masz już konto?</div>
      <p className="mb-3 text-xs text-zinc-500">Zaloguj się, żeby szybciej zarezerwować i zobaczyć historię wizyt.</p>
      <div className="space-y-2">
        <Link
          href="/panel-klienta/logowanie"
          className="block w-full rounded-xl border border-emerald-600 py-2 text-center text-sm font-semibold text-emerald-700 transition hover:bg-emerald-50"
        >
          Zaloguj się
        </Link>
        <Link
          href="/panel-klienta/rejestracja"
          className="block w-full rounded-xl bg-emerald-600 py-2 text-center text-sm font-semibold text-white transition hover:bg-emerald-700"
        >
          Zarejestruj się
        </Link>
      </div>
    </div>
  );
}

type CategoryFilterProps = {
  categories: string[];
  excluded: Set<string>;
  onToggleAll: () => void;
  onToggleCategory: (category: string) => void;
};

// Lista kategorii z polami wyboru — wspólna dla panelu bocznego (komputer) i przycisku filtrów (telefon).
function CategoryFilterList({ categories, excluded, onToggleAll, onToggleCategory }: CategoryFilterProps) {
  return (
    <>
      <label className="flex cursor-pointer items-center gap-2 rounded-lg px-1 py-1.5 text-sm hover:bg-zinc-50">
        <input
          type="checkbox"
          checked={excluded.size === 0}
          onChange={onToggleAll}
          className="h-4 w-4 shrink-0 accent-emerald-600"
        />
        <span className="font-medium text-zinc-900">Wszystkie</span>
      </label>
      <div className="my-2 border-t border-zinc-100" />
      <div className="max-h-[28rem] space-y-0.5 overflow-y-auto pr-1">
        {categories.map((category) => (
          <label
            key={category}
            className="flex cursor-pointer items-center gap-2 rounded-lg px-1 py-1.5 text-sm hover:bg-zinc-50"
          >
            <input
              type="checkbox"
              checked={!excluded.has(category)}
              onChange={() => onToggleCategory(category)}
              className="h-4 w-4 shrink-0 accent-emerald-600"
            />
            <span className="min-w-0 truncate text-zinc-700">{category}</span>
          </label>
        ))}
      </div>
    </>
  );
}

function CategoryFilterSidebar(props: CategoryFilterProps) {
  return (
    <div className="hidden min-w-0 self-start rounded-2xl border bg-white p-4 shadow-sm md:col-span-2 md:block xl:col-span-1 xl:sticky xl:top-8">
      <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-zinc-400">Kategorie</div>
      <CategoryFilterList {...props} />
    </div>
  );
}

// Słowo z dokumentu prawnego: link, gdy adres jest ustawiony (lib/legal.ts), inaczej zwykły tekst.
function LegalLink({ href, children }: { href: string | null; children: React.ReactNode }) {
  if (!href) return <span className="font-medium text-zinc-900">{children}</span>;
  return (
    <a href={href} target="_blank" rel="noreferrer" className="font-medium text-emerald-700 underline underline-offset-2">
      {children}
    </a>
  );
}

function SummaryRow({ label, value, onClick }: SummaryItem) {
  const filled = Boolean(value);
  const content = (
    <div className="flex items-start gap-2.5">
      <span
        className={
          "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full " +
          (filled ? "bg-emerald-500 text-white" : "border border-zinc-300")
        }
      >
        {filled ? <Check className="h-2.5 w-2.5" /> : null}
      </span>
      <div className="min-w-0">
        <div className="text-[11px] font-medium uppercase tracking-wide text-zinc-400">{label}</div>
        <div className={"break-words text-sm " + (filled ? "font-medium text-zinc-900" : "text-zinc-400")}>
          {value ?? "—"}
        </div>
      </div>
    </div>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="-m-1.5 block w-full rounded-lg p-1.5 text-left transition hover:bg-zinc-50"
      >
        {content}
      </button>
    );
  }
  return <div className="-m-1.5 p-1.5">{content}</div>;
}

function MobileSummaryBar({ items }: { items: SummaryItem[] }) {
  const filledItems = items.filter((item) => item.value);
  if (filledItems.length === 0) return null;

  return (
    <div className="mb-4 flex flex-wrap gap-2 md:hidden">
      {filledItems.map((item) => (
        <button
          key={item.label}
          type="button"
          onClick={item.onClick}
          disabled={!item.onClick}
          className="rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-left text-xs font-medium text-zinc-600 disabled:opacity-70"
        >
          <span className="text-zinc-400">{item.label}: </span>
          {item.value}
        </button>
      ))}
    </div>
  );
}

function OptionCard({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        "rounded-xl border p-3 text-left text-sm transition " +
        (selected
          ? "border-emerald-500 bg-emerald-50"
          : "border-zinc-200 hover:border-emerald-300 hover:bg-emerald-50/40")
      }
    >
      {children}
    </button>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-medium text-zinc-600">{label}</span>
      {children}
    </label>
  );
}
