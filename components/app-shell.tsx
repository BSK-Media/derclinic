"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import React from "react";
import { DragScroll } from "@/components/drag-scroll";
import { StickyXScrollbar } from "@/components/sticky-x-scrollbar";
import useSWR from "swr";
import { createPortal } from "react-dom";
import {
  BellRing,
  Calendar,
  CalendarArrowUp,
  CalendarClock,
  CalendarDays,
  ChartLine,
  DoorOpen,
  FlaskConical,
  Gift,
  History,
  LayoutGrid,
  Menu,
  MessageCircle,
  Newspaper,
  Package,
  ScrollText,
  Settings,
  ShoppingCart,
  Star,
  Stethoscope,
  Syringe,
  Ticket,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import { cn } from "@/lib/utils";
import { useAuth } from "@/components/auth-provider";
import { GlobalScanDialog } from "@/components/global-scan-dialog";
import { useIsStandalone } from "@/components/patient-bottom-nav";
import { GlobalSearch } from "@/components/global-search";
import {
  firstAllowedSidebarHref,
  hasSidebarPermission,
  sidebarHref,
  sidebarPermissionForPath,
  type SidebarPermission,
} from "@/lib/sidebar-permissions";

function useThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  const isDark = mounted && resolvedTheme === "dark";
  const toggle = () => setTheme(isDark ? "light" : "dark");
  return { isDark, toggle };
}

// Liczba nieprzeczytanych wiadomości czatu przy pozycji menu „Czat”.
function ChatUnreadBadge() {
  const { data } = useSWR<{ ok: boolean; unread?: number }>("/api/chat/unread", (url: string) => fetch(url).then((r) => r.json()), {
    refreshInterval: 15000,
  });
  const unread = data?.unread ?? 0;
  if (unread <= 0) return null;
  return (
    <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-600 px-1.5 text-[11px] font-bold text-white">
      {unread > 99 ? "99+" : unread}
    </span>
  );
}

type NavChild = {
  label: string;
  permission: SidebarPermission;
  icon: LucideIcon;
  // Własny adres podstrony (domyślnie adres zakładki dla uprawnienia).
  href?: string;
  // Tylko dla personelu recepcji/administracji (bez specjalisty).
  staffOnly?: boolean;
};

type NavItem = {
  label: string;
  permission: SidebarPermission;
  icon: LucideIcon;
  // Zakładki „córki” pokazywane pod zakładką „matką”.
  children?: NavChild[];
};

type HeaderNotification = {
  id: string;
  kind: "new" | "changed" | "canceled" | "approved" | "rejected" | "message";
  title: string;
  description: string;
  createdAt: string;
  appointmentId?: string;
  // Cel kliknięcia dla powiadomień, które nie dotyczą konkretnej wizyty
  // (np. prośba pacjenta o zmianę danych) — ma pierwszeństwo przed
  // appointmentId, jeśli oba są ustawione.
  href?: string;
  read: boolean;
};

type LocationOption = { id: string; name: string };

function LocationScopeSelect() {
  const { user } = useAuth();
  const { data } = useSWR(
    user ? "/api/location-scope" : null,
    (url: string) => fetch(url, { cache: "no-store" }).then((response) => response.json()),
    { revalidateOnFocus: true },
  );
  const locations = (data?.locations ?? []) as LocationOption[];
  const [value, setValue] = React.useState("__LOADING__");
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!data?.ok) return;
    setValue(data.selectedLocationId ?? "__ALL__");
  }, [data]);

  async function changeLocation(nextValue: string) {
    setValue(nextValue);
    setSaving(true);
    try {
      const response = await fetch("/api/location-scope", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ locationId: nextValue === "__ALL__" ? null : nextValue }),
      });
      if (response.ok) window.location.reload();
    } finally {
      setSaving(false);
    }
  }

  if (!user) return null;

  return (
    <label className="order-3 flex w-full min-w-0 items-center gap-2 md:order-none md:w-auto">
      <span className="hidden shrink-0 text-xs font-medium text-slate-500 dark:text-slate-400 xl:inline">
        Lokalizacja
      </span>
      <select
        value={value}
        onChange={(event) => changeLocation(event.target.value)}
        disabled={saving || value === "__LOADING__" || user.role !== "ADMIN"}
        className="h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800 shadow-sm outline-none focus:border-emerald-400 disabled:cursor-default disabled:opacity-90 dark:border-white/10 dark:bg-[#111827] dark:text-slate-100 md:w-[180px] xl:w-[220px]"
        aria-label="Filtr lokalizacji"
      >
        {user.role === "ADMIN" ? <option value="__ALL__">Wszystkie lokalizacje</option> : null}
        {locations.map((location) => (
          <option key={location.id} value={location.id}>
            {location.name}
          </option>
        ))}
      </select>
    </label>
  );
}

const NAV: NavItem[] = [
  { label: "Panel operacyjny", permission: "dashboard", icon: LayoutGrid },
  { label: "Kalendarz", permission: "calendar", icon: CalendarDays },
  {
    label: "Wizyty",
    permission: "appointments",
    icon: Calendar,
    children: [
      { label: "Dzisiejsze wizyty", permission: "today", icon: CalendarClock },
      { label: "Nadchodzące wizyty", permission: "appointments", icon: CalendarArrowUp, href: "/admin/visits/upcoming", staffOnly: true },
      { label: "Historia wizyt", permission: "appointments", icon: History, href: "/admin/visits/past", staffOnly: true },
    ],
  },
  { label: "Gabinety", permission: "rooms", icon: DoorOpen },
  { label: "Specjaliści", permission: "specialists", icon: Stethoscope },
  { label: "Pacjenci", permission: "patients", icon: Users },
  { label: "POS - Sprzedaż", permission: "pos", icon: ShoppingCart },
  { label: "Magazyn", permission: "inventory", icon: Package },
  { label: "Produkty", permission: "products", icon: FlaskConical },
  {
    label: "Zabiegi i Procedury",
    permission: "services",
    icon: Syringe,
  },
  { label: "Analityka", permission: "analytics", icon: ChartLine },
  { label: "Punkty lojalnościowe", permission: "loyalty", icon: Star },
  { label: "Logi", permission: "logs", icon: ScrollText },
  { label: "Powiadomienia push", permission: "push", icon: BellRing },
  { label: "Newsletter", permission: "newsletter", icon: Newspaper },
  { label: "Vouchery", permission: "vouchers", icon: Gift },
  { label: "Pakiety", permission: "packages", icon: Ticket },
  { label: "Czat", permission: "chat", icon: MessageCircle },
  // Ustawienia zawsze na samym końcu menu.
  { label: "Ustawienia", permission: "settings", icon: Settings },
];

type NavUser = { role: string; sidebarPermissions: SidebarPermission[] };

function navItemVisible(user: NavUser, permission: SidebarPermission) {
  return (
    hasSidebarPermission(user.role, user.sidebarPermissions, permission) &&
    // Admin i recepcja mają kalendarz wewnątrz zakładki Wizyty —
    // osobna pozycja "Kalendarz" zostaje tylko dla specjalisty.
    !(permission === "calendar" && user.role !== "SPECIALIST")
  );
}

function visibleChildren(user: NavUser, item: NavItem) {
  return (item.children ?? []).filter(
    (child) => navItemVisible(user, child.permission) && !(child.staffOnly && user.role === "SPECIALIST"),
  );
}

function childHref(child: NavChild, role: string) {
  return child.href ?? sidebarHref(child.permission, role);
}

function isActivePath(pathname: string, href: string) {
  const path = href.split("?")[0];
  return pathname === path || (path !== "/admin" && path !== "/specialist" && pathname.startsWith(path));
}

/** Wszystkie pozycje menu (także zakładki „córki”) — do dolnej nawigacji w PWA. */
function flatNav(user: NavUser) {
  return NAV.flatMap((item) => [
    ...(navItemVisible(user, item.permission) ? [{ key: item.permission as string, label: item.label, icon: item.icon, permission: item.permission, href: sidebarHref(item.permission, user.role) }] : []),
    ...visibleChildren(user, item).map((child) => ({
      key: `${item.permission}/${child.label}`,
      label: child.label,
      icon: child.icon,
      permission: child.permission,
      href: childHref(child, user.role),
    })),
  ]);
}

const NAV_LINK_CLASS = "flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-medium transition";
const NAV_ACTIVE = "bg-emerald-50 text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200";
const NAV_IDLE = "text-slate-700 hover:bg-slate-100/70 dark:text-slate-200 dark:hover:bg-white/5";
// Ikony menu: szare, fiolet (paleta „emerald”) tylko przy aktywnej pozycji.
const ICON_ACTIVE = "text-emerald-600 dark:text-emerald-300";
const ICON_IDLE = "text-slate-500 dark:text-slate-400";

/** Lista zakładek menu (boczne i mobilne): zakładki „matki” z wciętymi „córkami”. */
function NavLinks({ user, pathname, onNavigate }: { user: NavUser; pathname: string; onNavigate?: () => void }) {
  return (
    <>
      {NAV.map((item) => {
        const parentVisible = navItemVisible(user, item.permission);
        const children = visibleChildren(user, item);
        if (!parentVisible && children.length === 0) return null;
        const childLinks = children.map((child) => ({ child, href: childHref(child, user.role) }));
        const activeChild = childLinks.find(({ href }) => isActivePath(pathname, href));
        const href = sidebarHref(item.permission, user.role);
        const active = !activeChild && isActivePath(pathname, href);

        return (
          <div key={item.permission} className="space-y-1">
            {parentVisible ? (
              <Link href={href} onClick={onNavigate} className={cn(NAV_LINK_CLASS, active ? NAV_ACTIVE : NAV_IDLE)}>
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-white/70 shadow-sm ring-1 ring-black/5 dark:bg-white/5 dark:ring-white/10">
                  <item.icon aria-hidden className={cn("h-5 w-5", active ? ICON_ACTIVE : ICON_IDLE)} />
                </span>
                <span className="truncate">{item.label}</span>
                {item.permission === "chat" ? <ChatUnreadBadge /> : null}
              </Link>
            ) : null}
            {childLinks.length ? (
              <div className={cn("space-y-1", parentVisible && "ml-7 border-l border-slate-200 pl-3 dark:border-white/10")}>
                {childLinks.map(({ child, href: link }) => (
                  <Link
                    key={child.label}
                    href={link}
                    onClick={onNavigate}
                    className={cn(
                      "flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition",
                      activeChild?.href === link ? NAV_ACTIVE : NAV_IDLE,
                    )}
                  >
                    <child.icon aria-hidden className={cn("h-4 w-4 shrink-0", activeChild?.href === link ? ICON_ACTIVE : ICON_IDLE)} />
                    <span className="truncate">{child.label}</span>
                  </Link>
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
    </>
  );
}

function UserAvatar({
  name,
  avatarUrl,
  className = "h-8 w-8",
}: {
  name?: string | null;
  avatarUrl?: string | null;
  className?: string;
}) {
  const initials = (name ?? "U")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  if (avatarUrl) {
    return (
      <div className={cn("relative overflow-hidden rounded-full bg-slate-200", className)}>
        <img src={avatarUrl} alt={name ?? "Użytkownik"} className="h-full w-full object-cover" />
      </div>
    );
  }

  return (
    <div
      className={cn(
        "inline-flex items-center justify-center rounded-full bg-emerald-100 font-semibold text-emerald-800",
        className,
      )}
    >
      {initials || "U"}
    </div>
  );
}

function LogoBlock({ showThemeToggle = true }: { showThemeToggle?: boolean }) {
  const { user } = useAuth();
  const { isDark, toggle } = useThemeToggle();

  return (
    <div className="flex items-center gap-3 px-3 py-2">
      <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-full bg-white shadow-sm ring-1 ring-black/5 dark:ring-white/10">
        <img
          src="/derclinic-logo.webp"
          alt="DerClinic"
          className="h-full w-full object-contain contrast-150"
        />
      </div>
      <div className="min-w-0">
        <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
          DerClinic CRM
        </div>
        <div className="truncate text-xs text-slate-500 dark:text-slate-400">
          {user?.name ?? "Użytkownik"} • {user?.role ?? "—"}
          {user?.operatorName ? ` • ${user.operatorName}` : ""}
        </div>
      </div>
      {showThemeToggle ? (
        <button
          type="button"
          onClick={toggle}
          aria-label={isDark ? "Przełącz na jasny motyw" : "Przełącz na ciemny motyw"}
          className="ml-auto inline-flex h-9 w-9 items-center justify-center rounded-2xl border border-white/60 bg-white/70 shadow-sm backdrop-blur transition hover:bg-white dark:border-white/10 dark:bg-[#0b1220]/55 dark:hover:bg-white/10"
        >
          <span className="text-slate-700 dark:text-slate-200">{isDark ? "☀" : "☾"}</span>
        </button>
      ) : null}
    </div>
  );
}

function NotificationGlyph({ kind }: { kind: HeaderNotification["kind"] }) {
  const tone =
    kind === "canceled" || kind === "rejected"
      ? "bg-red-100 text-red-700 dark:bg-red-500/10 dark:text-red-300"
      : kind === "approved"
        ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
        : kind === "changed"
          ? "bg-amber-100 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300"
          : kind === "message"
            ? "bg-violet-100 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300"
            : "bg-sky-100 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300";
  const glyph =
    kind === "canceled" || kind === "rejected"
      ? "×"
      : kind === "approved"
        ? "✓"
        : kind === "changed"
          ? "↻"
          : kind === "message"
            ? "✉"
            : "＋";

  return (
    <span
      className={cn(
        "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-sm font-semibold",
        tone,
      )}
    >
      {glyph}
    </span>
  );
}

export function AppSidebar() {
  const pathname = usePathname();
  const { user, logout, switchOperator } = useAuth();

  return (
    <aside className="fixed left-0 top-0 z-50 hidden h-screen w-[280px] shrink-0 border-r border-white/70 bg-white/65 p-3 backdrop-blur dark:border-white/10 dark:bg-[#0b1220]/45 lg:block">
      <div className="flex h-full flex-col">
        <LogoBlock />

        {/* min-h-0 + overflow-y-auto: przy niskim oknie lista zakładek się
            przewija, a logo i przyciski na dole zostają na miejscu. */}
        <nav className="mt-3 min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain px-1 [scrollbar-width:thin]">
          {user ? <NavLinks user={user} pathname={pathname} /> : null}
        </nav>

        <div className="mt-2 space-y-2 rounded-2xl border border-white/60 bg-white/70 p-3 shadow-sm dark:border-white/10 dark:bg-[#0b1220]/55">
          <Link
            href="/account/security"
            className="block w-full rounded-2xl px-4 py-2 text-center text-sm font-medium text-slate-700 hover:bg-slate-100/70 dark:text-slate-200 dark:hover:bg-white/5"
          >
            Bezpieczeństwo konta
          </Link>
          {user?.operatorName ? (
            <button
              onClick={() => switchOperator()}
              className="w-full rounded-2xl px-4 py-2 text-center text-sm font-medium text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-white/5"
            >
              Zmień osobę ({user.operatorName})
            </button>
          ) : null}
          <button
            onClick={() => logout()}
            className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-900 shadow-sm hover:bg-slate-50 dark:border-white/10 dark:bg-white/5 dark:text-white dark:hover:bg-white/10"
          >
            Wyloguj
          </button>
        </div>
      </div>
    </aside>
  );
}

// Dolna nawigacja w zainstalowanej aplikacji (PWA) na telefonie: cztery najczęstsze sekcje
// dostępne dla roli + "Menu" otwierające pełną listę. W zwykłej przeglądarce i na komputerze
// jej nie ma (tam jest menu boczne / hamburger).
const BOTTOM_NAV_PRIORITY = ["today", "appointments", "calendar", "patients", "pos", "dashboard"] as const;

function StaffBottomNav() {
  const pathname = usePathname();
  const { user } = useAuth();
  const standalone = useIsStandalone();
  if (!standalone || !user) return null;

  const all = flatNav(user);
  const items = BOTTOM_NAV_PRIORITY.map((permission) => all.find((item) => item.permission === permission))
    .filter((item): item is (typeof all)[number] => Boolean(item))
    .slice(0, 4);

  return (
    <nav
      aria-label="Nawigacja dolna"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden dark:border-white/10 dark:bg-[#0b1220]/95"
    >
      <ul className="mx-auto flex max-w-xl items-stretch justify-around">
        {items.map((item) => {
          const href = item.href;
          const active = isActivePath(pathname, href);
          return (
            <li key={item.key} className="min-w-0 flex-1">
              <Link
                href={href}
                className={cn(
                  "flex flex-col items-center gap-0.5 px-1 py-2 text-[11px] font-medium",
                  active ? "text-emerald-700 dark:text-emerald-300" : "text-slate-500 dark:text-slate-400",
                )}
              >
                <item.icon aria-hidden className="h-5 w-5" />
                <span className="max-w-full truncate">{item.label}</span>
                {item.permission === "chat" ? <ChatUnreadBadge /> : null}
              </Link>
            </li>
          );
        })}
        <li className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event("staff-open-menu"))}
            className="flex w-full flex-col items-center gap-0.5 px-1 py-2 text-[11px] font-medium text-slate-500 dark:text-slate-400"
          >
            <Menu aria-hidden className="h-5 w-5" />
            <span>Menu</span>
          </button>
        </li>
      </ul>
    </nav>
  );
}

function MobileNav() {
  const pathname = usePathname();
  const { user, logout, switchOperator } = useAuth();
  const [open, setOpen] = React.useState(false);
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);

  // Zamknij menu po zmianie strony
  React.useEffect(() => {
    setOpen(false);
  }, [pathname]);

  // Przycisk "Menu" w dolnej nawigacji (PWA) otwiera to samo menu boczne.
  React.useEffect(() => {
    const openMenu = () => setOpen(true);
    window.addEventListener("staff-open-menu", openMenu);
    return () => window.removeEventListener("staff-open-menu", openMenu);
  }, []);

  // Esc zamyka, blokada scrolla tła gdy otwarte
  React.useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <div className="lg:hidden">
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Otwórz menu"
        aria-expanded={open}
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/60 bg-white/70 shadow-sm backdrop-blur transition hover:bg-white dark:border-white/10 dark:bg-[#0b1220]/55 dark:hover:bg-white/10"
      >
        <span className="flex flex-col gap-1">
          <span className="h-0.5 w-5 rounded-full bg-slate-700 dark:bg-slate-200" />
          <span className="h-0.5 w-5 rounded-full bg-slate-700 dark:bg-slate-200" />
          <span className="h-0.5 w-5 rounded-full bg-slate-700 dark:bg-slate-200" />
        </span>
      </button>

      {open && mounted
        ? createPortal(
            <div className="fixed inset-0 z-[100] lg:hidden">
              <div className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} />
              <div className="absolute bottom-0 left-0 top-0 flex w-[300px] max-w-[85vw] animate-[mobilenav_0.2s_ease-out] flex-col overflow-y-auto border-r border-slate-200 bg-white p-3 shadow-2xl dark:border-white/10 dark:bg-[#0b1220]">
                <style>{`@keyframes mobilenav { from { transform: translateX(-100%); } to { transform: translateX(0); } }`}</style>
                <div className="flex items-center justify-between">
                  <LogoBlock showThemeToggle={false} />
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="Zamknij menu"
                    className="inline-flex h-10 w-10 items-center justify-center rounded-2xl text-xl text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10"
                  >
                    ✕
                  </button>
                </div>

                <nav className="mt-3 flex-1 space-y-1 overflow-y-auto px-1">
                  {user ? <NavLinks user={user} pathname={pathname} onNavigate={() => setOpen(false)} /> : null}
                </nav>

                <div className="mt-2 space-y-2 rounded-2xl border border-white/60 bg-white/70 p-3 shadow-sm dark:border-white/10 dark:bg-[#0b1220]/55">
                  <Link
                    href="/account/security"
                    onClick={() => setOpen(false)}
                    className="block w-full rounded-2xl px-4 py-2 text-center text-sm font-medium text-slate-700 hover:bg-slate-100/70 dark:text-slate-200 dark:hover:bg-white/5"
                  >
                    Bezpieczeństwo konta
                  </Link>
                  {user?.operatorName ? (
                    <button
                      onClick={() => switchOperator()}
                      className="w-full rounded-2xl px-4 py-2 text-center text-sm font-medium text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-white/5"
                    >
                      Zmień osobę ({user.operatorName})
                    </button>
                  ) : null}
                  <button
                    onClick={() => logout()}
                    className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-900 shadow-sm hover:bg-slate-50 dark:border-white/10 dark:bg-white/5 dark:text-white dark:hover:bg-white/10"
                  >
                    Wyloguj
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

export function AppHeader() {
  const { user } = useAuth();
  const { isDark, toggle } = useThemeToggle();
  const [notificationsOpen, setNotificationsOpen] = React.useState(false);
  const [notificationsLoading, setNotificationsLoading] = React.useState(false);
  const [notifications, setNotifications] = React.useState<HeaderNotification[]>([]);
  const notificationsRef = React.useRef<HTMLDivElement>(null);
  const profileHref = user?.role === "SPECIALIST" ? "/specialist" : "/admin/profile";
  const unreadCount = notifications.filter((notification) => !notification.read).length;

  const loadNotifications = React.useCallback(async () => {
    if (!user?.id) {
      setNotifications([]);
      return;
    }
    setNotificationsLoading(true);
    try {
      const response = await fetch("/api/notifications", { cache: "no-store" });
      const result = await response.json().catch(() => ({}));
      if (response.ok && result?.ok) setNotifications(result.notifications ?? []);
    } finally {
      setNotificationsLoading(false);
    }
  }, [user?.id]);

  React.useEffect(() => {
    loadNotifications();
    const timer = window.setInterval(loadNotifications, 15_000);
    return () => window.clearInterval(timer);
  }, [loadNotifications]);

  React.useEffect(() => {
    function closeOnOutsideClick(event: MouseEvent) {
      if (notificationsRef.current && !notificationsRef.current.contains(event.target as Node)) {
        setNotificationsOpen(false);
      }
    }
    document.addEventListener("mousedown", closeOnOutsideClick);
    return () => document.removeEventListener("mousedown", closeOnOutsideClick);
  }, []);

  async function toggleNotificationRead(notificationId: string, nextRead: boolean) {
    const previous = notifications;
    setNotifications((current) =>
      current.map((notification) =>
        notification.id === notificationId ? { ...notification, read: nextRead } : notification,
      ),
    );
    const response = await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ notificationId, read: nextRead }),
    });
    if (!response.ok) setNotifications(previous);
  }

  return (
    <header className="sticky top-0 z-40 w-full border-b border-white/60 bg-white/70 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur dark:border-white/10 dark:bg-[#0b1220]/55 lg:px-6">
      <div className="flex flex-wrap items-center gap-3 lg:gap-4">
        <MobileNav />
        <GlobalSearch />
        <LocationScopeSelect />

        <div className="flex items-center gap-3">
          <div ref={notificationsRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setNotificationsOpen((current) => !current);
                loadNotifications();
              }}
              className="relative inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-white/60 bg-white/70 shadow-sm backdrop-blur transition hover:bg-white dark:border-white/10 dark:bg-[#0b1220]/55 dark:hover:bg-white/10"
              aria-label="Powiadomienia"
              aria-expanded={notificationsOpen}
            >
              <span className="text-slate-700 dark:text-slate-200">🔔</span>
              {unreadCount > 0 ? (
                // Liczba nieprzeczytanych powiadomień (od 10 w górę "9+").
                <span
                  aria-label={`${unreadCount} nieprzeczytanych powiadomień`}
                  className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[11px] font-bold leading-none text-white ring-2 ring-white dark:ring-[#0b1220]"
                >
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              ) : null}
            </button>

            {notificationsOpen ? (
              <div className="fixed inset-x-3 top-[calc(100%-6px)] z-50 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-white/10 dark:bg-[#0b1220] lg:absolute lg:inset-x-auto lg:right-0 lg:top-[calc(100%+10px)] lg:w-[min(390px,calc(100vw-32px))]">
                <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-white/10">
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">
                      Powiadomienia
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {unreadCount > 0
                        ? `${unreadCount} nieprzeczytane`
                        : "Wszystkie powiadomienia przeczytane"}
                    </div>
                  </div>
                </div>

                <div className="max-h-[420px] overflow-y-auto">
                  {notificationsLoading && notifications.length === 0 ? (
                    <div className="px-4 py-8 text-center text-sm text-slate-500">Ładowanie…</div>
                  ) : null}
                  {!notificationsLoading && notifications.length === 0 ? (
                    <div className="px-4 py-8 text-center text-sm text-slate-500">
                      Brak powiadomień.
                    </div>
                  ) : null}
                  {notifications.map((notification) => {
                    const content = (
                      <>
                        <NotificationGlyph kind={notification.kind} />
                        <div className="min-w-0 flex-1">
                          <div
                            className={cn(
                              "truncate text-sm text-slate-900 dark:text-white",
                              notification.read ? "font-medium" : "font-semibold",
                            )}
                          >
                            {notification.title}
                          </div>
                          <div className="mt-0.5 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                            {notification.description}
                          </div>
                          <div className="mt-1 text-[11px] text-slate-400">
                            {new Date(notification.createdAt).toLocaleString("pl-PL", {
                              day: "2-digit",
                              month: "2-digit",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </div>
                        </div>
                      </>
                    );

                    return (
                      <div
                        key={notification.id}
                        className={cn(
                          "flex items-start gap-2 border-b border-slate-100 p-3 last:border-b-0 dark:border-white/10",
                          notification.read
                            ? "bg-white dark:bg-[#0b1220]"
                            : "bg-emerald-50/60 dark:bg-emerald-500/5",
                        )}
                      >
                        {(() => {
                          const href =
                            notification.href ??
                            (notification.appointmentId
                              ? `/specialist/appointments/${notification.appointmentId}`
                              : null);
                          return href ? (
                            <Link
                              href={href}
                              onClick={() => setNotificationsOpen(false)}
                              className="flex min-w-0 flex-1 items-start gap-3 rounded-xl p-1 transition hover:bg-slate-50 dark:hover:bg-white/5"
                            >
                              {content}
                            </Link>
                          ) : (
                            <div className="flex min-w-0 flex-1 items-start gap-3 p-1">{content}</div>
                          );
                        })()}
                        <button
                          type="button"
                          onClick={() =>
                            toggleNotificationRead(notification.id, !notification.read)
                          }
                          className={cn(
                            "mt-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border text-sm font-bold transition",
                            notification.read
                              ? "border-emerald-200 bg-emerald-50 text-emerald-600 hover:border-slate-300 hover:bg-white hover:text-slate-500 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:hover:bg-white/5 dark:hover:text-slate-300"
                              : "border-slate-200 bg-white text-slate-500 hover:border-emerald-300 hover:text-emerald-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-300",
                          )}
                          aria-label={
                            notification.read
                              ? "Oznacz jako nieprzeczytane"
                              : "Oznacz jako przeczytane"
                          }
                          title={
                            notification.read
                              ? "Oznacz jako nieprzeczytane"
                              : "Oznacz jako przeczytane"
                          }
                        >
                          ✓
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>

          <Link
            href={profileHref}
            className="hidden items-center gap-3 rounded-2xl border border-white/60 bg-white/70 px-3 py-2 shadow-sm backdrop-blur dark:border-white/10 dark:bg-[#0b1220]/55 sm:flex"
            aria-label="Open profile"
          >
            <UserAvatar name={user?.name} avatarUrl={user?.avatarUrl} className="h-8 w-8" />
            <div>
              <div className="text-sm font-medium text-slate-700 dark:text-slate-200">
                {user?.name ?? "Użytkownik"}
              </div>
              {user?.jobTitle ? (
                <div className="text-xs text-slate-400">{user.jobTitle}</div>
              ) : null}
            </div>
            <span className="text-slate-400">▾</span>
          </Link>

          <button
            type="button"
            onClick={toggle}
            className="inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-white/60 bg-white/70 shadow-sm backdrop-blur transition hover:bg-white dark:border-white/10 dark:bg-[#0b1220]/55 dark:hover:bg-white/10"
            aria-label={isDark ? "Przełącz na jasny motyw" : "Przełącz na ciemny motyw"}
          >
            <span className="text-slate-700 dark:text-slate-200">{isDark ? "☀" : "◐"}</span>
          </button>
        </div>
      </div>
    </header>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const standalone = useIsStandalone();
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, stopImpersonation } = useAuth();
  const requiredPermission = sidebarPermissionForPath(pathname);
  const hasAccess =
    !requiredPermission ||
    (!!user && hasSidebarPermission(user.role, user.sidebarPermissions, requiredPermission));

  React.useEffect(() => {
    if (loading || !user || hasAccess) return;
    router.replace(firstAllowedSidebarHref(user.role, user.sidebarPermissions));
  }, [hasAccess, loading, router, user]);

  return (
    <div className="min-h-screen w-full bg-gradient-to-b from-[#eef3f7] via-[#eef3f7] to-[#f7fbff] text-slate-900 dark:from-[#070b13] dark:via-[#070b13] dark:to-[#0b1220] dark:text-white">
      <AppSidebar />
      <div className="flex min-h-screen w-full flex-col lg:pl-[280px]">
        {user?.impersonatedBy ? (
          <div className="sticky top-0 z-50 flex flex-wrap items-center justify-between gap-2 bg-amber-500 px-4 py-2 text-sm font-medium text-amber-950">
            <span>
              Pracujesz na koncie: {user.name} ({user.role === "MANAGER" ? "manager" : user.role === "RECEPTION" ? "recepcja" : "specjalista"}) — zalogowany jako administrator {user.impersonatedBy.name}
            </span>
            <button
              type="button"
              onClick={() => void stopImpersonation()}
              className="rounded-lg bg-amber-950 px-3 py-1 text-xs font-semibold text-amber-50 hover:bg-amber-900"
            >
              Wróć do konta administratora
            </button>
          </div>
        ) : null}
        <AppHeader />
        <main className={cn("flex-1 px-4 py-6 lg:px-6", standalone && "pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-6")}>
          {!loading && hasAccess ? children : null}
          {!loading && user && !hasAccess ? (
            <div className="rounded-3xl border border-white/60 bg-white/80 p-6 text-sm text-slate-600 shadow-sm backdrop-blur dark:border-white/10 dark:bg-[#0b1220]/55 dark:text-slate-300">
              Przekierowanie do dostępnej sekcji…
            </div>
          ) : null}
        </main>
      </div>
      <DragScroll />
      <StickyXScrollbar />
      {!loading && user ? <GlobalScanDialog /> : null}
      {user ? <StaffBottomNav /> : null}
    </div>
  );
}
