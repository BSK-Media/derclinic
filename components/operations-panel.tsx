"use client";

import * as React from "react";
import Link from "next/link";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatPLNFromGrosze } from "@/lib/money";
import { useAuth } from "@/components/auth-provider";
import { hasSidebarPermission } from "@/lib/sidebar-permissions";

type Shortage = { productId: string; name: string; unit: string; warehouse: string; quantity: number; minimum: number };
type Expiring = {
  lotId: string;
  productId: string;
  name: string;
  unit: string;
  warehouse: string;
  batch: string;
  quantity: number;
  expiry: string;
  expired: boolean;
};
export type PanelData = {
  date: string;
  completed: number;
  remaining: number;
  firstVisits: number;
  revenue: number | null;
  shortages: Shortage[];
  expiring: Expiring[];
};

const plDate = (key: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${key}T12:00:00`).toLocaleDateString("pl-PL", options);

function plural(n: number, one: string, few: string, many: string) {
  if (n === 1) return one;
  const last = n % 10;
  const lastTwo = n % 100;
  return last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14) ? few : many;
}

function Column({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 py-4 first:pt-0 last:pb-0 md:px-5 md:py-0 md:first:pl-0 md:last:pr-0">
      <div className="text-sm font-semibold text-slate-700 dark:text-slate-200">{title}</div>
      {children}
    </div>
  );
}

// Nazwa prowadzi do karty produktu, o ile konto ma dostęp do „Produktów”.
function ProductName({ id, name }: { id: string; name: string }) {
  const { user } = useAuth();
  if (!user || !hasSidebarPermission(user.role, user.sidebarPermissions, "products")) {
    return <div className="font-medium">{name}</div>;
  }
  return (
    <Link href={`/admin/products/${id}`} className="block font-medium underline-offset-2 hover:underline">
      {name}
    </Link>
  );
}

const VALUE = "mt-2 text-3xl font-semibold tracking-tight text-slate-900 dark:text-white";
const HINT = "mt-1 text-sm text-slate-500 dark:text-slate-400";

export function OperationsPanel({ data }: { data?: PanelData }) {
  const [list, setList] = React.useState<"shortages" | "expiring" | null>(null);
  const showRevenue = !data || data.revenue !== null;

  const alert = (kind: "shortages" | "expiring", label: string) => {
    const count = data ? data[kind].length : null;
    return (
      <button
        type="button"
        onClick={() => setList(kind)}
        disabled={!count}
        className="flex w-full items-baseline gap-2 rounded-lg py-1 text-left enabled:hover:underline"
      >
        <span className={`text-2xl font-semibold ${count ? "text-orange-600 dark:text-orange-300" : "text-slate-400"}`}>
          {count ?? "—"}
        </span>
        <span className="text-sm text-slate-700 dark:text-slate-200">{label}</span>
      </button>
    );
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Panel operacyjny</h1>
        <div className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {data ? `Dziś · ${plDate(data.date, { day: "numeric", month: "long", year: "numeric" })}` : " "}
        </div>
      </div>

      <div
        className={`grid divide-y divide-slate-200 rounded-2xl border border-white/60 bg-white/80 p-5 shadow-sm backdrop-blur md:divide-x md:divide-y-0 dark:divide-white/10 dark:border-white/10 dark:bg-[#0b1220]/55 ${
          showRevenue ? "md:grid-cols-4" : "md:grid-cols-3"
        }`}
      >
        <Column title="Odbyte wizyty">
          <Link href="/admin/today" className={`${VALUE} block hover:underline`}>
            {data?.completed ?? "—"}
          </Link>
          {data ? (
            <Link href={`/admin/visits?view=list&day=${data.date}&upcoming=1`} className={`${HINT} block underline underline-offset-2`}>
              {data.remaining} {plural(data.remaining, "wizyta", "wizyty", "wizyt")} przed nami
            </Link>
          ) : null}
        </Column>
        {showRevenue ? (
          <Column title="Przychód">
            <Link href="/admin/analytics" className={`${VALUE} block hover:underline`}>
              {data?.revenue != null ? formatPLNFromGrosze(data.revenue) : "—"}
            </Link>
          </Column>
        ) : null}
        <Column title="Nowi pacjenci">
          <Link href="/admin/patients" className={`${VALUE} block hover:underline`}>
            {data?.firstVisits ?? "—"}
          </Link>
          <div className={HINT}>Pierwsza wizyta</div>
        </Column>
        <Column title="Alerty magazynowe">
          <div className="mt-1">
            {alert("shortages", "Braki magazynowe")}
            {alert("expiring", "Zbliżające się terminy ważności")}
          </div>
        </Column>
      </div>

      <Dialog open={list !== null} onOpenChange={(open) => !open && setList(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{list === "expiring" ? "Zbliżające się terminy ważności" : "Braki magazynowe"}</DialogTitle>
          </DialogHeader>
          <ul className="divide-y divide-slate-200 text-sm dark:divide-white/10">
            {list === "shortages"
              ? data?.shortages.map((row) => (
                  <li key={`${row.productId}-${row.warehouse}`} className="py-3">
                    <ProductName id={row.productId} name={row.name} />
                    <div className="text-slate-500 dark:text-slate-400">{row.warehouse}</div>
                    <div>
                      Stan: {row.quantity} {row.unit} · minimum: {row.minimum} {row.unit}
                    </div>
                  </li>
                ))
              : null}
            {list === "expiring"
              ? data?.expiring.map((row) => (
                  <li key={row.lotId} className="py-3">
                    <ProductName id={row.productId} name={row.name} />
                    <div className="text-slate-500 dark:text-slate-400">
                      {row.warehouse} · {row.quantity} {row.unit}
                    </div>
                    <div>
                      Partia: {row.batch} · ważne do{" "}
                      {plDate(row.expiry, { day: "2-digit", month: "2-digit", year: "numeric" })}
                      {row.expired ? <span className="ml-2 font-semibold text-red-600">po terminie</span> : null}
                    </div>
                  </li>
                ))
              : null}
          </ul>
        </DialogContent>
      </Dialog>
    </div>
  );
}
