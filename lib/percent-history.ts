// Historia procentu specjalisty: procent obowiązujący w dniu wizyty (ogólny albo wyjątek od zabiegu).
// Zmiana procentu działa od momentu zmiany i nie przelicza poprzednich okresów (SpecialistPercentChange).
import { prisma } from "@/lib/db";

export type PercentChangeRow = {
  serviceId: string | null;
  percent: number | null;
  effectiveFrom: Date;
};

export type PercentExplanation = {
  percent: number;
  kind: "exception" | "general";
  /** Od kiedy obowiązuje ten procent; null = od początku (stan sprzed historii). */
  since: Date | null;
};

const sinceOf = (date: Date) => (date.getTime() <= 0 ? null : date);

/** Oś czasu procentów jednego specjalisty. Gdy brak wpisów historii, obowiązują wartości bieżące (fallback). */
export class PercentTimeline {
  private general: PercentChangeRow[] = [];
  private byService = new Map<string, PercentChangeRow[]>();

  constructor(
    rows: PercentChangeRow[],
    private fallbackGeneral: number,
    private fallbackOverrides: Map<string, number> = new Map(),
  ) {
    const sorted = [...rows].sort((a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime());
    for (const row of sorted) {
      if (row.serviceId) {
        const list = this.byService.get(row.serviceId) ?? [];
        list.push(row);
        this.byService.set(row.serviceId, list);
      } else {
        this.general.push(row);
      }
    }
  }

  private static latest(rows: PercentChangeRow[] | undefined, at: Date): PercentChangeRow | null {
    let found: PercentChangeRow | null = null;
    for (const row of rows ?? []) {
      if (row.effectiveFrom.getTime() <= at.getTime()) found = row;
      else break;
    }
    return found;
  }

  /** Procent ogólny obowiązujący w danym momencie. */
  generalAt(at: Date): number {
    const row = PercentTimeline.latest(this.general, at);
    if (row && row.percent !== null) return row.percent;
    // Przed pierwszym wpisem historii (lub bez historii) — najstarszy znany procent albo bieżący.
    return this.general[0]?.percent ?? this.fallbackGeneral;
  }

  /** Procent za zabieg w danym momencie wraz ze źródłem: wyjątek (jeśli obowiązywał) albo procent ogólny, i od kiedy obowiązuje. */
  explain(serviceId: string | null | undefined, at: Date): PercentExplanation {
    if (serviceId) {
      const list = this.byService.get(serviceId);
      if (list) {
        const row = PercentTimeline.latest(list, at);
        if (row && row.percent !== null) return { percent: row.percent, kind: "exception", since: sinceOf(row.effectiveFrom) };
      } else if (this.general.length === 0 && this.fallbackOverrides.has(serviceId)) {
        return { percent: this.fallbackOverrides.get(serviceId)!, kind: "exception", since: null };
      }
    }
    const row = PercentTimeline.latest(this.general, at);
    return { percent: this.generalAt(at), kind: "general", since: row ? sinceOf(row.effectiveFrom) : null };
  }

  /** Procent za zabieg w danym momencie: wyjątek (jeśli obowiązywał), w przeciwnym razie ogólny. */
  at(serviceId: string | null | undefined, at: Date): number {
    return this.explain(serviceId, at).percent;
  }
}

/** Osie czasu procentów wielu specjalistów naraz. */
export async function loadPercentTimelines(
  specialists: { id: string; payoutPercent: number | null }[],
  fallbackOverrides?: Map<string, Map<string, number>>,
): Promise<Map<string, PercentTimeline>> {
  const result = new Map<string, PercentTimeline>();
  if (specialists.length === 0) return result;
  const rows = await prisma.specialistPercentChange.findMany({
    where: { specialistId: { in: specialists.map((s) => s.id) } },
    select: { specialistId: true, serviceId: true, percent: true, effectiveFrom: true },
  });
  const bySpecialist = new Map<string, PercentChangeRow[]>();
  for (const row of rows) {
    const list = bySpecialist.get(row.specialistId) ?? [];
    list.push({ serviceId: row.serviceId, percent: row.percent, effectiveFrom: row.effectiveFrom });
    bySpecialist.set(row.specialistId, list);
  }
  for (const specialist of specialists) {
    result.set(
      specialist.id,
      new PercentTimeline(bySpecialist.get(specialist.id) ?? [], specialist.payoutPercent ?? 0, fallbackOverrides?.get(specialist.id)),
    );
  }
  return result;
}

/** Zapis zmiany procentu od teraz (ogólny: serviceId = null; wyjątek: serviceId, percent = null usuwa wyjątek). */
export async function recordPercentChange(input: {
  specialistId: string;
  serviceId?: string | null;
  percent: number | null;
  changedById?: string | null;
  effectiveFrom?: Date;
}) {
  await prisma.specialistPercentChange.create({
    data: {
      specialistId: input.specialistId,
      serviceId: input.serviceId ?? null,
      percent: input.percent,
      effectiveFrom: input.effectiveFrom ?? new Date(),
      changedById: input.changedById ?? null,
    },
  });
}

/**
 * Zmiana procentu od wskazanego momentu (`from` = null: od teraz). Zmiana wstecz zastępuje wpisy historii od tego
 * momentu; okresy wcześniejsze zostają bez zmian (dla ogólnego procentu zachowujemy dotychczasową wartość jako bazę).
 */
export async function applyPercentChange(input: {
  specialistId: string;
  serviceId?: string | null;
  percent: number | null;
  previousPercent: number | null;
  changedById: string;
  from: Date | null;
}) {
  const { from, previousPercent, ...change } = input;
  if (!from) return recordPercentChange(change);

  const scope = { specialistId: input.specialistId, serviceId: input.serviceId ?? null };
  const needsBaseline =
    !scope.serviceId &&
    from.getTime() > 0 &&
    previousPercent !== null &&
    (await prisma.specialistPercentChange.count({ where: { ...scope, effectiveFrom: { lt: from } } })) === 0;

  await prisma.specialistPercentChange.deleteMany({ where: { ...scope, effectiveFrom: { gte: from } } });
  if (needsBaseline) await recordPercentChange({ ...change, percent: previousPercent, effectiveFrom: new Date(0) });
  await recordPercentChange({ ...change, effectiveFrom: from });
}
