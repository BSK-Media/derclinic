"use client";

import Link from "next/link";
import useSWR from "swr";
import { ShieldAlert } from "lucide-react";
import { Card } from "@/components/ui/card";
import { ProposalActions, proposalDetail, proposalTitle } from "@/components/patient-booking-block";
import type { BlockTriggers } from "@/lib/booking-block-rules";

const fetcher = (url: string) => fetch(url).then((response) => response.json());

type Proposal = {
  id: string;
  createdAt: string;
  reason: string;
  triggers: BlockTriggers | null;
  patient: { id: string; name: string; phone: string | null };
};

export default function BlockProposalsPage() {
  const { data, mutate } = useSWR<{ ok: boolean; proposals: Proposal[] }>("/api/admin/booking-blocks/proposals", fetcher);
  const proposals = data?.ok ? data.proposals : [];

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <Link href="/admin/patients" className="text-sm text-zinc-500 hover:text-zinc-800 dark:hover:text-white">
          ← Pacjenci
        </Link>
        <h1 className="mt-2 flex items-center gap-2 text-xl font-semibold">
          <ShieldAlert className="h-5 w-5 text-amber-600" /> Propozycje blokad rezerwacji online
        </h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Pacjenci, którzy osiągnęli limity odwołań, przełożeń lub nieobecności. Blokada wchodzi w życie dopiero po Twojej decyzji.
        </p>
      </div>

      {data && proposals.length === 0 ? <p className="text-sm text-zinc-500">Brak propozycji do rozpatrzenia.</p> : null}

      {proposals.map((proposal) => (
        <Card key={proposal.id} className="space-y-3 p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <Link href={`/admin/patients/${proposal.patient.id}`} className="font-semibold text-violet-700 hover:underline dark:text-violet-300">
              {proposal.patient.name}
            </Link>
            {proposal.patient.phone ? <span className="text-sm text-zinc-500">{proposal.patient.phone}</span> : null}
          </div>
          <div>
            <div className="text-sm font-semibold">{proposalTitle(proposal)}</div>
            <div className="text-sm text-zinc-600 dark:text-zinc-300">{proposalDetail(proposal)}</div>
          </div>
          <ProposalActions
            patientId={proposal.patient.id}
            proposal={proposal}
            historyHref={`/admin/patients/${proposal.patient.id}#patient-reliability`}
            onChanged={() => void mutate()}
          />
        </Card>
      ))}
    </div>
  );
}
