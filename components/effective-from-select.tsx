"use client";

import * as React from "react";
import { Input } from "@/components/ui/input";

export type EffectiveFromState = { mode: "now" | "month" | "date" | "all"; date: string };
export const EFFECTIVE_NOW: EffectiveFromState = { mode: "now", date: "" };

/** Wartość dla API: "now" | "month" | "all" | "RRRR-MM-DD" (null, gdy nie wybrano daty). */
export function effectiveFromValue(state: EffectiveFromState): string | null {
  if (state.mode !== "date") return state.mode;
  return state.date || null;
}

// Od kiedy obowiązuje zmiana procentu. Domyślnie od teraz; wstecz — od 1. dnia miesiąca, od daty albo dla całej historii.
export function EffectiveFromSelect({ value, onChange }: { value: EffectiveFromState; onChange: (next: EffectiveFromState) => void }) {
  return (
    <div>
      <div className="text-sm font-medium">Obowiązuje od</div>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <select
          value={value.mode}
          onChange={(event) => onChange({ ...value, mode: event.target.value as EffectiveFromState["mode"] })}
          className="h-10 rounded-xl border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-zinc-950"
          aria-label="Od kiedy obowiązuje zmiana procentu"
        >
          <option value="now">od teraz</option>
          <option value="month">od 1. dnia tego miesiąca</option>
          <option value="date">od wybranej daty</option>
          <option value="all">dla całej historii</option>
        </select>
        {value.mode === "date" ? (
          <Input type="date" value={value.date} onChange={(event) => onChange({ ...value, date: event.target.value })} className="w-44" />
        ) : null}
      </div>
      {value.mode !== "now" ? (
        <div className="mt-1 max-w-md text-xs text-amber-700 dark:text-amber-300">
          Wizyty od wybranego momentu zostaną przeliczone nowym procentem (zastępuje wcześniejsze zmiany z tego okresu).
        </div>
      ) : null}
    </div>
  );
}
