"use client";

import * as React from "react";
import Link from "next/link";
import useSWR from "swr";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Phone } from "lucide-react";
import { useAuth } from "@/components/auth-provider";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isAdminLike } from "@/lib/roles";

const fetcher = (url: string) => fetch(url).then((response) => response.json());

type LocationRow = { id: string; name: string; phone: string | null };

export default function LocationPhonesPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const { data, mutate } = useSWR<{ ok: boolean; locations: LocationRow[] }>(
    user && isAdminLike(user.role) ? "/api/admin/settings/location-phones" : null,
    fetcher,
  );
  const [values, setValues] = React.useState<Record<string, string>>({});
  const [savingId, setSavingId] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!loading && user && !isAdminLike(user.role)) router.replace("/admin");
  }, [loading, user, router]);
  React.useEffect(() => {
    if (data?.ok) setValues(Object.fromEntries(data.locations.map((location) => [location.id, location.phone ?? ""])));
  }, [data]);

  if (loading || !user || !isAdminLike(user.role)) return null;

  async function save(location: LocationRow) {
    setSavingId(location.id);
    try {
      const res = await fetch("/api/admin/settings/location-phones", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: location.id, phone: values[location.id] ?? "" }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out?.ok) return toast.error(out?.message || "Nie udało się zapisać numeru.");
      toast.success(`Zapisano numer dla: ${location.name}`);
      await mutate();
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div>
        <Link href="/admin/settings" className="text-sm text-zinc-500 hover:text-zinc-800 dark:hover:text-white">
          ← Ustawienia
        </Link>
        <h1 className="mt-2 flex items-center gap-2 text-xl font-semibold">
          <Phone className="h-5 w-5 text-violet-600" /> Telefon recepcji
        </h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Numer widoczny dla pacjenta, któremu zablokowano rezerwację online (przycisk „Zadzwoń do recepcji”). Dla każdej lokalizacji osobno.
        </p>
      </div>
      {data?.ok
        ? data.locations.map((location) => (
            <Card key={location.id} className="flex flex-wrap items-end gap-3 p-4">
              <div className="min-w-48 flex-1 space-y-1.5">
                <label className="text-sm font-medium" htmlFor={`phone-${location.id}`}>
                  {location.name}
                </label>
                <Input
                  id={`phone-${location.id}`}
                  inputMode="tel"
                  placeholder="np. 570 070 750"
                  value={values[location.id] ?? ""}
                  onChange={(event) => setValues({ ...values, [location.id]: event.target.value })}
                />
              </div>
              <Button onClick={() => save(location)} disabled={savingId === location.id}>
                Zapisz
              </Button>
            </Card>
          ))
        : null}
    </div>
  );
}
