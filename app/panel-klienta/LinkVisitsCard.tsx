"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/**
 * "Umawiałaś wizytę przed założeniem konta?" — wysyła kod na e-mail z wcześniejszej rezerwacji,
 * a po wpisaniu kodu łączy stare wizyty z kontem.
 */
export function LinkVisitsCard({ compact = false }: { compact?: boolean }) {
  const router = useRouter();
  const [step, setStep] = React.useState<"idle" | "code">("idle");
  const [code, setCode] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [info, setInfo] = React.useState<string | null>(null);

  async function requestCode() {
    setBusy(true);
    try {
      const res = await fetch("/api/patient/link-visits/request", { method: "POST" });
      const out = await res.json().catch(() => null);
      if (!res.ok) return toast.error(out?.message ?? "Nie udało się wysłać kodu. Spróbuj za chwilę.");
      setInfo(out?.message ?? null);
      setStep("code");
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    setBusy(true);
    try {
      const res = await fetch("/api/patient/link-visits/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const out = await res.json().catch(() => null);
      if (!res.ok || !out?.ok) return toast.error(out?.message ?? "Nie udało się połączyć wizyt.");
      toast.success(out.message);
      setStep("idle");
      setCode("");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={"rounded-2xl border border-zinc-200 bg-white shadow-sm " + (compact ? "mt-4 p-4" : "mt-5 p-5 sm:p-6")}>
      <div className="mb-1 text-sm font-semibold text-zinc-900">Umawiałaś/eś wizytę przed założeniem konta?</div>
      {step === "idle" ? (
        <>
          <p className="mb-3 text-xs text-zinc-500">
            Wyślemy kod na adres e-mail podany przy tamtej rezerwacji. Po wpisaniu kodu wcześniejsze wizyty pojawią się
            na Twoim koncie.
          </p>
          <Button type="button" onClick={requestCode} disabled={busy} className="rounded-xl">
            {busy ? "Wysyłanie…" : "Wyślij kod na e-mail"}
          </Button>
        </>
      ) : (
        <>
          <p className="mb-3 text-xs text-zinc-500">{info}</p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="Kod z e-maila"
              aria-label="Kod z e-maila"
              className="h-10 w-40 rounded-xl border border-zinc-300 bg-white px-3 text-center text-base tracking-widest"
            />
            <Button type="button" onClick={confirm} disabled={busy || code.length !== 6} className="rounded-xl">
              {busy ? "Łączenie…" : "Połącz wizyty"}
            </Button>
            <button type="button" onClick={requestCode} disabled={busy} className="text-xs text-zinc-500 underline">
              Wyślij kod ponownie
            </button>
          </div>
        </>
      )}
    </div>
  );
}
