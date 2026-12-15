"use client";

import * as React from "react";
import Link from "next/link";
import useSWR from "swr";
import { toast } from "sonner";
import { Ban, ShieldAlert } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useConfirm } from "@/components/confirm-provider";
import {
  BLOCK_DURATIONS,
  BLOCK_DURATION_LABELS,
  triggersDetail,
  triggersTitle,
  type BlockDuration,
  type BlockTriggers,
} from "@/lib/booking-block-rules";

const fetcher = (url: string) => fetch(url).then((response) => response.json());

const dateTime = new Intl.DateTimeFormat("pl-PL", {
  timeZone: "Europe/Warsaw",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const dateOnly = new Intl.DateTimeFormat("pl-PL", { timeZone: "Europe/Warsaw", day: "2-digit", month: "2-digit", year: "numeric" });

export type BlockView = {
  id: string;
  status: "PROPOSED" | "ACTIVE" | "DISMISSED" | "LIFTED";
  reason: string;
  triggers: BlockTriggers | null;
  createdAt: string;
  decidedAt: string | null;
  decidedByName: string | null;
  startsAt: string | null;
  endsAt: string | null;
  note: string | null;
  liftedAt: string | null;
  liftedByName: string | null;
  expired: boolean;
};

export type ProposalRow = { id: string; reason: string; triggers: BlockTriggers | null };

export function proposalTitle(proposal: { triggers: BlockTriggers | null }) {
  return proposal.triggers ? triggersTitle(proposal.triggers) : "Propozycja blokady rezerwacji online";
}

export function proposalDetail(proposal: { reason: string; triggers: BlockTriggers | null }) {
  return proposal.triggers ? triggersDetail(proposal.triggers) : proposal.reason;
}

export function BlockDecisionDialog({
  open,
  onClose,
  patientId,
  proposalId,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  patientId: string;
  proposalId?: string;
  onDone: () => void;
}) {
  const [duration, setDuration] = React.useState<BlockDuration>("30D");
  const [endDate, setEndDate] = React.useState("");
  const [note, setNote] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  async function submit() {
    if (duration === "DATE" && !endDate) return toast.error("Wskaż datę końca blokady.");
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/patients/${patientId}/booking-block`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ duration, endDate: duration === "DATE" ? endDate : undefined, note, proposalId }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out?.ok) return toast.error(out?.message || "Nie udało się wprowadzić blokady.");
      toast.success("Blokada rezerwacji online została wprowadzona.");
      onClose();
      onDone();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Blokada rezerwacji online</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-zinc-600 dark:text-zinc-300">
          Pacjent nie umówi wizyty samodzielnie przez stronę ani aplikację. Nadal może korzystać z konta i umawiać wizyty telefonicznie przez
          recepcję.
        </p>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="block-duration">Czas trwania</Label>
            <select
              id="block-duration"
              value={duration}
              onChange={(event) => setDuration(event.target.value as BlockDuration)}
              className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-zinc-950"
            >
              {BLOCK_DURATIONS.map((key) => (
                <option key={key} value={key}>
                  {BLOCK_DURATION_LABELS[key]}
                </option>
              ))}
            </select>
          </div>
          {duration === "DATE" ? (
            <div className="space-y-1.5">
              <Label htmlFor="block-date">Ostatni dzień blokady</Label>
              <Input id="block-date" type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} />
            </div>
          ) : null}
          <div className="space-y-1.5">
            <Label htmlFor="block-note">Notatka (widoczna tylko dla personelu)</Label>
            <Input id="block-note" value={note} maxLength={300} onChange={(event) => setNote(event.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Anuluj
          </Button>
          <Button onClick={submit} disabled={saving}>
            Wprowadź blokadę
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Przyciski propozycji blokady: „Zobacz historię”, „Odrzuć propozycję”, „Wprowadź blokadę”.
export function ProposalActions({
  patientId,
  proposal,
  onChanged,
  historyHref,
}: {
  patientId: string;
  proposal: ProposalRow;
  onChanged: () => void;
  historyHref?: string;
}) {
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  async function dismiss() {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/patients/${patientId}/booking-block`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "dismiss", id: proposal.id }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out?.ok) return toast.error(out?.message || "Nie udało się odrzucić propozycji.");
      toast.success("Propozycja została odrzucona.");
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {historyHref ? (
          <Link
            href={historyHref}
            className="inline-flex h-9 items-center rounded-xl border border-zinc-200 px-3 text-sm font-medium text-zinc-600 transition hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
          >
            Zobacz historię
          </Link>
        ) : (
          <Button
            variant="outline"
            size="sm"
            onClick={() => document.getElementById("patient-reliability")?.scrollIntoView({ behavior: "smooth", block: "start" })}
          >
            Zobacz historię
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={dismiss} disabled={busy}>
          Odrzuć propozycję
        </Button>
        <Button size="sm" onClick={() => setDialogOpen(true)} disabled={busy}>
          Wprowadź blokadę
        </Button>
      </div>
      <BlockDecisionDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        patientId={patientId}
        proposalId={proposal.id}
        onDone={onChanged}
      />
    </>
  );
}

function statusLabel(block: BlockView) {
  if (block.status === "LIFTED") return "Zdjęta";
  if (block.status === "DISMISSED") return "Propozycja odrzucona";
  if (block.expired) return "Wygasła";
  return block.status;
}

export function PatientBookingBlock({ patientId }: { patientId: string }) {
  const confirm = useConfirm();
  const { data, mutate } = useSWR<{ ok: boolean; active: BlockView | null; proposal: BlockView | null; history: BlockView[] }>(
    `/api/admin/patients/${patientId}/booking-block`,
    fetcher,
  );
  const [dialogOpen, setDialogOpen] = React.useState(false);
  if (!data?.ok) return null;
  const { active, proposal, history } = data;

  async function lift() {
    if (!active) return;
    const accepted = await confirm({
      title: "Zdjąć blokadę?",
      message: "Pacjent znowu będzie mógł samodzielnie rezerwować wizyty online.",
      confirmLabel: "Zdejmij blokadę",
    });
    if (!accepted) return;
    const res = await fetch(`/api/admin/patients/${patientId}/booking-block`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "lift", id: active.id }),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok || !out?.ok) return toast.error(out?.message || "Nie udało się zdjąć blokady.");
    toast.success("Blokada została zdjęta.");
    await mutate();
  }

  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <Ban className="h-4 w-4 text-violet-600" /> Rezerwacja online
        </h2>
        {!active && !proposal ? (
          <Button variant="outline" size="sm" onClick={() => setDialogOpen(true)}>
            Zablokuj rezerwację online
          </Button>
        ) : null}
      </div>

      {proposal ? (
        <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 dark:border-amber-500/40 dark:bg-amber-500/10">
          <div className="flex items-start gap-2">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div>
              <div className="text-sm font-semibold">{proposalTitle(proposal)}</div>
              <div className="text-sm text-zinc-700 dark:text-zinc-300">{proposalDetail(proposal)}</div>
              <div className="mt-1 text-sm text-zinc-700 dark:text-zinc-300">Czy chcesz zablokować możliwość samodzielnej rezerwacji wizyt online?</div>
            </div>
          </div>
          <ProposalActions patientId={patientId} proposal={proposal} onChanged={() => void mutate()} />
        </div>
      ) : null}

      {active ? (
        <div className="space-y-2 rounded-xl border border-red-300 bg-red-50 p-3 text-sm dark:border-red-500/40 dark:bg-red-500/10">
          <div className="font-semibold text-red-700 dark:text-red-300">Samodzielna rezerwacja online jest zablokowana</div>
          <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
            <div>
              <dt className="text-zinc-500">Przyczyna</dt>
              <dd>{active.triggers ? triggersDetail(active.triggers) : active.reason}</dd>
            </div>
            <div>
              <dt className="text-zinc-500">Obowiązuje</dt>
              <dd>
                od {active.startsAt ? dateTime.format(new Date(active.startsAt)) : "—"}{" "}
                {active.endsAt ? `do ${dateTime.format(new Date(active.endsAt))}` : "do odwołania"}
              </dd>
            </div>
            <div>
              <dt className="text-zinc-500">Zatwierdził(a)</dt>
              <dd>{active.decidedByName ?? "—"}</dd>
            </div>
            {active.note ? (
              <div>
                <dt className="text-zinc-500">Notatka</dt>
                <dd>{active.note}</dd>
              </div>
            ) : null}
          </dl>
          <Button variant="outline" size="sm" onClick={lift}>
            Zdejmij blokadę
          </Button>
        </div>
      ) : null}

      {!active && !proposal ? <p className="text-sm text-zinc-500">Brak aktywnej blokady — pacjent może rezerwować wizyty online.</p> : null}

      {history.length > 0 ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-zinc-600 dark:text-zinc-300">Historia ograniczeń ({history.length})</summary>
          <ul className="mt-2 space-y-2">
            {history.map((block) => (
              <li key={block.id} className="rounded-lg border border-zinc-200 p-2 dark:border-zinc-800">
                <div className="font-medium">
                  {statusLabel(block)} · {dateOnly.format(new Date(block.createdAt))}
                </div>
                <div className="text-zinc-600 dark:text-zinc-300">{block.triggers ? triggersDetail(block.triggers) : block.reason}</div>
                {block.startsAt ? (
                  <div className="text-zinc-500">
                    Obowiązywała od {dateOnly.format(new Date(block.startsAt))}{" "}
                    {block.endsAt ? `do ${dateOnly.format(new Date(block.endsAt))}` : "do odwołania"}
                    {block.decidedByName ? ` · zatwierdził(a): ${block.decidedByName}` : ""}
                  </div>
                ) : null}
                {block.liftedAt ? (
                  <div className="text-zinc-500">
                    Zdjęta {dateTime.format(new Date(block.liftedAt))}
                    {block.liftedByName ? ` przez ${block.liftedByName}` : ""}
                  </div>
                ) : null}
                {block.status === "DISMISSED" && block.decidedByName ? (
                  <div className="text-zinc-500">Odrzucił(a): {block.decidedByName}</div>
                ) : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <BlockDecisionDialog open={dialogOpen} onClose={() => setDialogOpen(false)} patientId={patientId} onDone={() => void mutate()} />
    </Card>
  );
}
