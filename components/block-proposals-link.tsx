"use client";

import Link from "next/link";
import useSWR from "swr";

const fetcher = (url: string) => fetch(url).then((response) => response.json());

// Odnośnik w nagłówku listy pacjentów — widoczny tylko, gdy są propozycje blokad do rozpatrzenia.
export function BlockProposalsLink() {
  const { data } = useSWR<{ ok: boolean; proposals: unknown[] }>("/api/admin/booking-blocks/proposals", fetcher);
  const count = data?.ok ? data.proposals.length : 0;
  if (count === 0) return null;
  return (
    <Link
      href="/admin/patients/block-proposals"
      className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800 transition hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200"
    >
      Propozycje blokad
      <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-600 px-1 text-[11px] font-bold text-white">{count}</span>
    </Link>
  );
}
