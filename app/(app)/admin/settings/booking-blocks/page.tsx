"use client";

import * as React from "react";
import Link from "next/link";
import useSWR from "swr";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Ban } from "lucide-react";
import { useAuth } from "@/components/auth-provider";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isAdminLike } from "@/lib/roles";
import { DEFAULT_BOOKING_BLOCK_SETTINGS, type BookingBlockSettingsValue } from "@/lib/booking-block-rules";

const fetcher = (url: string) => fetch(url).then((response) => response.json());

type Form = Record<Exclude<keyof BookingBlockSettingsValue, "enabled" | "cancelCountMode">, string> & {
  enabled: boolean;
  cancelCountMode: "ALL" | "LATE";
};

function toForm(settings: BookingBlockSettingsValue): Form {
  return {
    enabled: settings.enabled,
    newCancel: String(settings.newCancel),
    newResched: String(settings.newResched),
    newNoShow: String(settings.newNoShow),
    retCancel: String(settings.retCancel),
    retResched: String(settings.retResched),
    retNoShow: String(settings.retNoShow),
    windowMonthsNew: String(settings.windowMonthsNew),
    windowMonthsReturning: String(settings.windowMonthsReturning),
    cancelCountMode: settings.cancelCountMode,
    lateHours: String(settings.lateHours),
  };
}

function NumberCell({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  return (
    <Input
      type="number"
      inputMode="numeric"
      min={0}
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="h-9 w-24"
    />
  );
}

export default function BookingBlockSettingsPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const { data, mutate } = useSWR<{ ok: boolean; settings: BookingBlockSettingsValue }>(
    user && isAdminLike(user.role) ? "/api/admin/settings/booking-blocks" : null,
    fetcher,
  );
  const [form, setForm] = React.useState<Form | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!loading && user && !isAdminLike(user.role)) router.replace("/admin");
  }, [loading, user, router]);
  React.useEffect(() => {
    if (data?.ok && !form) setForm(toForm(data.settings));
  }, [data, form]);

  if (loading || !user || !isAdminLike(user.role) || !form) return null;
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm({ ...form, [key]: value });

  async function save() {
    if (!form) return;
    setSaving(true);
    try {
      const res = await fetch("/api/admin/settings/booking-blocks", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          enabled: form.enabled,
          newCancel: Number(form.newCancel),
          newResched: Number(form.newResched),
          newNoShow: Number(form.newNoShow),
          retCancel: Number(form.retCancel),
          retResched: Number(form.retResched),
          retNoShow: Number(form.retNoShow),
          windowMonthsNew: Number(form.windowMonthsNew),
          windowMonthsReturning: Number(form.windowMonthsReturning),
          cancelCountMode: form.cancelCountMode,
          lateHours: Number(form.lateHours),
        }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out?.ok) return toast.error(out?.message || "Nie udało się zapisać ustawień.");
      toast.success("Ustawienia zapisane.");
      await mutate();
    } finally {
      setSaving(false);
    }
  }

  const rows: Array<{ label: string; newKey: keyof Form; retKey: keyof Form }> = [
    { label: "Liczba odwołanych wizyt", newKey: "newCancel", retKey: "retCancel" },
    { label: "Liczba przełożonych wizyt", newKey: "newResched", retKey: "retResched" },
    { label: "Nieobecności bez odwołania", newKey: "newNoShow", retKey: "retNoShow" },
    { label: "Okres weryfikacji (miesiące)", newKey: "windowMonthsNew", retKey: "windowMonthsReturning" },
  ];

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <Link href="/admin/settings" className="text-sm text-zinc-500 hover:text-zinc-800 dark:hover:text-white">
          ← Ustawienia
        </Link>
        <h1 className="mt-2 flex items-center gap-2 text-xl font-semibold">
          <Ban className="h-5 w-5 text-violet-600" /> Blokada rezerwacji online
        </h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Gdy pacjent osiągnie któryś z limitów, system tylko proponuje blokadę samodzielnej rezerwacji online. Decyzję zawsze podejmuje
          pracownik w karcie pacjenta.
        </p>
      </div>

      <Card className="space-y-5 p-5">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={form.enabled} onChange={(event) => set("enabled", event.target.checked)} />
          Proponuj blokady rezerwacji online
        </label>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-zinc-500">
              <tr>
                <th className="py-2 pr-3 font-medium">Parametr</th>
                <th className="py-2 pr-3 font-medium">Nowy pacjent</th>
                <th className="py-2 font-medium">Pacjent powracający</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.label} className="border-t border-zinc-200 dark:border-zinc-800">
                  <td className="py-2 pr-3">{row.label}</td>
                  <td className="py-2 pr-3">
                    <NumberCell label={`${row.label} — nowy pacjent`} value={String(form[row.newKey])} onChange={(value) => set(row.newKey, value as never)} />
                  </td>
                  <td className="py-2">
                    <NumberCell label={`${row.label} — pacjent powracający`} value={String(form[row.retKey])} onChange={(value) => set(row.retKey, value as never)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-zinc-500">
          Nowy pacjent to osoba, która nie odbyła jeszcze żadnej wizyty w klinice. Wpisz 0, aby wyłączyć dany limit. Liczone są tylko zmiany z
          inicjatywy pacjenta; zmiany z inicjatywy kliniki nie wchodzą do limitów.
        </p>

        <div className="space-y-2 rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
          <div className="text-sm font-medium">Które odwołane wizyty wliczać do limitu</div>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name="mode" checked={form.cancelCountMode === "ALL"} onChange={() => set("cancelCountMode", "ALL")} />
            Wszystkie odwołane wizyty
          </label>
          <label className="flex flex-wrap items-center gap-2 text-sm">
            <input type="radio" name="mode" checked={form.cancelCountMode === "LATE"} onChange={() => set("cancelCountMode", "LATE")} />
            Tylko odwołane na mniej niż
            <Input
              type="number"
              min={1}
              aria-label="Liczba godzin przed terminem"
              value={form.lateHours}
              onChange={(event) => set("lateHours", event.target.value)}
              className="h-9 w-20"
            />
            godz. przed planowanym terminem (np. 24 lub 48)
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button onClick={save} disabled={saving}>
            Zapisz
          </Button>
          <Button variant="outline" onClick={() => setForm(toForm(DEFAULT_BOOKING_BLOCK_SETTINGS))}>
            Przywróć wartości domyślne
          </Button>
        </div>
      </Card>
    </div>
  );
}
