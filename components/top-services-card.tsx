"use client";

import * as React from "react";
import useSWR from "swr";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatPLNFromGrosze } from "@/lib/money";
import { warsawParts } from "@/lib/warsaw-time";

const fetcher = (url: string) => fetch(url).then((r) => r.json());
const MONTHS = ["Styczeń", "Luty", "Marzec", "Kwiecień", "Maj", "Czerwiec", "Lipiec", "Sierpień", "Wrzesień", "Październik", "Listopad", "Grudzień"];
const FIRST_YEAR = 2025;
const SELECT =
  "h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-emerald-400 dark:border-white/10 dark:bg-[#111827]";

const pad = (n: number) => String(n).padStart(2, "0");
const plDay = (key: string) => key.split("-").reverse().join(".");

type Mode = "month" | "year" | "range";

export function TopServicesCard({ showRevenue }: { showRevenue: boolean }) {
  const [today] = React.useState(() => warsawParts());
  const [mode, setMode] = React.useState<Mode>("month");
  const [month, setMonth] = React.useState(today.month);
  const [year, setYear] = React.useState(today.year);
  const [rangeFrom, setRangeFrom] = React.useState(`${today.year}-${pad(today.month)}-01`);
  const [rangeTo, setRangeTo] = React.useState(`${today.year}-${pad(today.month)}-${pad(today.day)}`);

  const from = mode === "range" ? rangeFrom : `${year}-${pad(mode === "month" ? month : 1)}-01`;
  const lastDay = new Date(Date.UTC(year, mode === "month" ? month : 12, 0)).getUTCDate();
  const to = mode === "range" ? rangeTo : `${year}-${pad(mode === "month" ? month : 12)}-${pad(lastDay)}`;
  const valid = Boolean(from && to && from <= to);

  const { data, isLoading } = useSWR(valid ? `/api/dashboard/services?from=${from}&to=${to}` : null, fetcher);
  const services: { name: string; count: number; revenue: number }[] = data?.services ?? [];
  const label =
    mode === "month" ? `${MONTHS[month - 1]} ${year}` : mode === "year" ? `Rok ${year}` : `${plDay(from)} – ${plDay(to)}`;
  const columns = showRevenue ? 3 : 2;

  return (
    <div className="rounded-2xl border border-white/60 bg-white/80 p-5 shadow-sm backdrop-blur dark:border-white/10 dark:bg-[#0b1220]/55">
      <div className="text-base font-semibold">Najczęściej wykonywane usługi</div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select aria-label="Rodzaj okresu" className={SELECT} value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
          <option value="month">Miesiąc</option>
          <option value="year">Cały rok</option>
          <option value="range">Zakres dat</option>
        </select>
        {mode === "month" ? (
          <select aria-label="Miesiąc" className={SELECT} value={month} onChange={(e) => setMonth(Number(e.target.value))}>
            {MONTHS.map((name, index) => (
              <option key={name} value={index + 1}>
                {name}
              </option>
            ))}
          </select>
        ) : null}
        {mode !== "range" ? (
          <select aria-label="Rok" className={SELECT} value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {Array.from({ length: today.year - FIRST_YEAR + 1 }, (_, i) => today.year - i).map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        ) : (
          <>
            <Input type="date" aria-label="Od" className="w-40" value={rangeFrom} onChange={(e) => setRangeFrom(e.target.value)} />
            <Input type="date" aria-label="Do" className="w-40" value={rangeTo} onChange={(e) => setRangeTo(e.target.value)} />
          </>
        )}
      </div>

      <div className="mt-4 text-sm font-semibold text-slate-700 dark:text-slate-200">
        {valid ? label : "Wybierz poprawny zakres dat"}
        {valid && data ? <span className="font-normal text-slate-500 dark:text-slate-400"> · łącznie usług: {data.total}</span> : null}
      </div>

      <div className="mt-2 overflow-hidden rounded-2xl border border-white/60 bg-white/60 dark:border-white/10 dark:bg-white/5">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Usługa</TableHead>
              <TableHead>Liczba usług</TableHead>
              {showRevenue ? <TableHead className="text-right">Przychód</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {services.length === 0 ? (
              <TableRow>
                <TableCell colSpan={columns} className="text-slate-500">
                  {isLoading ? "Ładowanie…" : "Brak wykonanych usług w tym okresie."}
                </TableCell>
              </TableRow>
            ) : null}
            {services.map((row) => (
              <TableRow key={row.name}>
                <TableCell className="font-medium">{row.name}</TableCell>
                <TableCell>{row.count}</TableCell>
                {showRevenue ? <TableCell className="text-right">{formatPLNFromGrosze(row.revenue)}</TableCell> : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
