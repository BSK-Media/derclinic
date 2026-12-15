export const SIDEBAR_PERMISSION_KEYS = [
  "dashboard",
  "calendar",
  // "Wizyty dziś" — nadawane automatycznie razem z "appointments" (brak osobnej opcji w ustawieniach).
  "today",
  "appointments",
  "specialists",
  "patients",
  "pos",
  "inventory",
  "products",
  "services",
  "locations",
  "analytics",
  "settings",
  // Zakładka wyłącznie dla administratora — patrz komentarz przy
  // DEFAULT_NON_ADMIN_PERMISSIONS i celowy brak wpisu w
  // SIDEBAR_PERMISSION_OPTIONS niżej.
  "loyalty",
  // Dziennik zdarzeń (kto/co/kiedy) — wyłącznie administrator. Nigdy nie
  // nadawany pracownikom, nawet gdyby trafił do zapisanych uprawnień
  // (patrz ADMIN_ONLY_PERMISSIONS i normalizeSidebarPermissions).
  "logs",
  // Powiadomienia push i poczta e-mail (ustawienia wysyłki, ręczna wysyłka,
  // dzienniki) — tak jak logi, wyłącznie administrator.
  "push",
  "email",
  // Newsletter (wiadomości e-mail do klientów ze zgodą marketingową) — jak push
  // i poczta, tylko administrator i manager.
  "newsletter",
  // Czat wewnętrzny — dostępny dla każdego pracownika (nie ma osobnej opcji w ustawieniach kont).
  "chat",
  // Sprzedaż voucherów (kart podarunkowych) i pakietów zabiegów — jak POS: administrator, manager i recepcja.
  "vouchers",
  "packages",
  // Gabinety: zajętość i lista — administrator, manager i recepcja.
  "rooms",
] as const;

export type SidebarPermission = (typeof SIDEBAR_PERMISSION_KEYS)[number];

export const SIDEBAR_PERMISSION_OPTIONS: ReadonlyArray<{
  key: SidebarPermission;
  label: string;
}> = [
  { key: "dashboard", label: "Panel operacyjny" },
  { key: "calendar", label: "Kalendarz" },
  { key: "appointments", label: "Wizyty" },
  { key: "rooms", label: "Gabinety" },
  { key: "specialists", label: "Specjaliści" },
  { key: "patients", label: "Pacjenci" },
  { key: "pos", label: "POS - Sprzedaż" },
  { key: "vouchers", label: "Vouchery" },
  { key: "packages", label: "Pakiety" },
  { key: "inventory", label: "Magazyn" },
  { key: "products", label: "Produkty" },
  { key: "services", label: "Zabiegi i Procedury" },
  { key: "locations", label: "Lokalizacje" },
  { key: "analytics", label: "Analityka" },
  { key: "settings", label: "Ustawienia" },
];

const ALL_PERMISSIONS = [...SIDEBAR_PERMISSION_KEYS];

// Sekcje, do których nie ma dostępu żaden pracownik niebędący adminem —
// odfiltrowywane także z uprawnień zapisanych w bazie/tokenie.
const ADMIN_ONLY_PERMISSIONS: readonly SidebarPermission[] = ["logs", "push", "email", "newsletter"];

// Dotychczasowy zakres menu dla pracowników, z wyłączeniem sekcji zastrzeżonych
// domyślnie dla administratora.
const DEFAULT_NON_ADMIN_PERMISSIONS: SidebarPermission[] = SIDEBAR_PERMISSION_KEYS.filter(
  (key) =>
    key !== "analytics" &&
    key !== "rooms" &&
    key !== "specialists" &&
    key !== "locations" &&
    key !== "pos" &&
    key !== "vouchers" &&
    key !== "packages" &&
    key !== "loyalty" &&
    !ADMIN_ONLY_PERMISSIONS.includes(key),
);

export function normalizeSidebarPermissions(role: string, value: unknown): SidebarPermission[] {
  const base = normalizeBasePermissions(role, value);
  // Kto widzi Wizyty, widzi też Wizyty dziś, a każdy pracownik ma Czat (zapisane w bazie listy uprawnień nie znają tych kluczy).
  const withExtras = (extra: SidebarPermission[]) =>
    SIDEBAR_PERMISSION_KEYS.filter((key) => extra.includes(key) || base.includes(key));
  const extras: SidebarPermission[] = ["chat"];
  // Recepcja sprzedaje vouchery i pakiety oraz widzi specjalistów z ich rozliczeniami (istniejące konta z zapisaną listą menu też).
  if (role === "RECEPTION") extras.push("vouchers", "packages", "specialists", "rooms");
  if (base.includes("appointments")) extras.push("today");
  return withExtras(extras);
}

function normalizeBasePermissions(role: string, value: unknown): SidebarPermission[] {
  if (role === "ADMIN") return [...ALL_PERMISSIONS];
  // Manager: wszystko oprócz dziennika zdarzeń (logów) — niezależnie od zapisanych uprawnień.
  if (role === "MANAGER") return ALL_PERMISSIONS.filter((key) => key !== "logs");

  if (!Array.isArray(value)) {
    return role === "RECEPTION"
      ? SIDEBAR_PERMISSION_KEYS.filter(
          (key) =>
            key === "locations" || key === "pos" || DEFAULT_NON_ADMIN_PERMISSIONS.includes(key),
        )
      : [...DEFAULT_NON_ADMIN_PERMISSIONS];
  }

  const allowed = new Set<SidebarPermission>(SIDEBAR_PERMISSION_KEYS);
  return SIDEBAR_PERMISSION_KEYS.filter(
    (key) => value.includes(key) && allowed.has(key) && !ADMIN_ONLY_PERMISSIONS.includes(key),
  );
}

export function hasSidebarPermission(
  role: string,
  permissions: unknown,
  permission: SidebarPermission,
) {
  return normalizeSidebarPermissions(role, permissions).includes(permission);
}

export function sidebarPermissionForPath(pathname: string): SidebarPermission | null {
  const path = pathname.split("?")[0];

  if (path === "/specialist") return "dashboard";
  if (path.startsWith("/specialist/today") || path.startsWith("/admin/today")) return "today";
  if (path.startsWith("/specialist/calendar")) return "calendar";
  if (path.startsWith("/specialist/appointments") || path.startsWith("/specialist/schedule")) {
    return "appointments";
  }

  if (path === "/api/dashboard" || path === "/api/dashboard/services") return "dashboard";
  if (path.startsWith("/api/specialist/appointments")) return "appointments";

  // Recepcja może przejść z listy wizyt do podglądu profilu specjalisty,
  // nawet jeśli nie ma osobnej sekcji „Specjaliści” w menu.
  // Grafik specjalisty również dostępny dla recepcji.
  if (
    /^\/admin\/specialists\/[^/]+$/.test(path) ||
    /^\/api\/admin\/specialists\/[^/]+\/overview$/.test(path) ||
    /^\/api\/admin\/specialists\/[^/]+\/schedule$/.test(path)
  ) {
    return "appointments";
  }

  if (path.startsWith("/admin/specialists") || path.startsWith("/api/admin/specialists")) {
    return "specialists";
  }
  if (path.startsWith("/admin/calendar")) return "calendar";
  if (path.startsWith("/admin/rooms") || path.startsWith("/api/admin/rooms")) return "rooms";
  if (path.startsWith("/api/admin/consumption-adjustments")) return "appointments";
  if (
    path.startsWith("/admin/appointments") ||
    path.startsWith("/admin/visits") ||
    path.startsWith("/api/admin/appointments")
  ) {
    return "appointments";
  }
  if (
    path.startsWith("/admin/patients") ||
    path.startsWith("/admin/new-patients") ||
    path.startsWith("/api/admin/patients") ||
    path.startsWith("/api/admin/booking-blocks")
  ) {
    return "patients";
  }
  if (path.startsWith("/admin/pos") || path.startsWith("/api/admin/sales")) {
    return "pos";
  }
  if (
    path.startsWith("/admin/inventory") ||
    path.startsWith("/admin/warehouses") ||
    path.startsWith("/admin/supplies") ||
    path.startsWith("/api/admin/inventory") ||
    path.startsWith("/api/admin/warehouses") ||
    path.startsWith("/api/admin/stocks")
  ) {
    return "inventory";
  }
  if (path.startsWith("/admin/products") || path.startsWith("/api/admin/products")) {
    return "products";
  }
  if (
    path.startsWith("/admin/services") ||
    path.startsWith("/admin/procedures") ||
    path.startsWith("/admin/clinic-treatments") ||
    path.startsWith("/api/admin/services")
  ) {
    return "services";
  }
  if (
    path.startsWith("/admin/locations") ||
    path.startsWith("/api/admin/locations")
  ) {
    return "locations";
  }
  if (
    path.startsWith("/admin/analytics") ||
    path.startsWith("/admin/revenue") ||
    path.startsWith("/admin/settlements") ||
    path.startsWith("/api/admin/settlements")
  ) {
    return "analytics";
  }
  // Płatności zgłoszone przy rezerwacji online (BLIK / przelew) — część obsługi wizyt.
  if (path.startsWith("/admin/payments") || path.startsWith("/api/admin/payment-requests")) {
    return "appointments";
  }
  if (path.startsWith("/admin/loyalty") || path.startsWith("/api/admin/loyalty")) {
    return "loyalty";
  }
  if (path.startsWith("/admin/logs") || path.startsWith("/api/admin/logs")) {
    return "logs";
  }
  if (path.startsWith("/admin/push") || path.startsWith("/api/admin/push")) {
    return "push";
  }
  if (path.startsWith("/admin/email") || path.startsWith("/api/admin/email")) {
    return "email";
  }
  if (path.startsWith("/admin/newsletter") || path.startsWith("/api/admin/newsletter")) {
    return "newsletter";
  }
  if (path.startsWith("/chat") || path.startsWith("/api/chat")) return "chat";
  if (path.startsWith("/admin/vouchers") || path.startsWith("/api/admin/vouchers")) return "vouchers";
  if (path.startsWith("/admin/packages") || path.startsWith("/api/admin/packages")) return "packages";
  if (
    path.startsWith("/admin/settings") ||
    path.startsWith("/admin/profile") ||
    path.startsWith("/api/admin/settings/booking-blocks") ||
    path.startsWith("/api/admin/settings/location-phones")
  ) {
    return "settings";
  }
  if (path === "/admin") return "dashboard";

  return null;
}

export function sidebarHref(permission: SidebarPermission, role: string) {
  if (permission === "dashboard") return role === "SPECIALIST" ? "/specialist" : "/admin";
  if (permission === "calendar") {
    // Admin i recepcja mają kalendarz wewnątrz zakładki Wizyty.
    return role === "SPECIALIST" ? "/specialist/calendar" : "/admin/visits?view=calendar";
  }
  if (permission === "today") return role === "SPECIALIST" ? "/specialist/today" : "/admin/today";
  if (permission === "appointments") {
    return role === "SPECIALIST" ? "/specialist/appointments" : "/admin/visits";
  }

  const hrefs: Record<
    Exclude<SidebarPermission, "dashboard" | "appointments" | "calendar" | "today">,
    string
  > = {
    rooms: "/admin/rooms",
    specialists: "/admin/specialists",
    patients: "/admin/patients",
    pos: "/admin/pos",
    inventory: "/admin/inventory",
    products: "/admin/products",
    services: "/admin/services",
    locations: "/admin/locations",
    analytics: "/admin/analytics",
    settings: "/admin/settings",
    loyalty: "/admin/loyalty",
    logs: "/admin/logs",
    push: "/admin/push",
    email: "/admin/email",
    newsletter: "/admin/newsletter",
    chat: "/chat",
    vouchers: "/admin/vouchers",
    packages: "/admin/packages",
  };

  return hrefs[permission];
}

export function firstAllowedSidebarHref(role: string, permissions: unknown) {
  const first = normalizeSidebarPermissions(role, permissions)[0];
  return first ? sidebarHref(first, role) : "/access-denied";
}
