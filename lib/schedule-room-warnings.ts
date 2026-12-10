// Ostrzeżenia przy zapisie grafiku: ktoś inny ma w tych samych godzinach ten sam gabinet.
// To tylko ostrzeżenie — grafik niczego nie rezerwuje.
import { prisma } from "@/lib/db";

type Block = { startTime: string; endTime: string; roomId?: string | null };
type OtherBlock = Block & { specialist: { name: string }; room: { name: string } | null };

const WEEKDAYS = ["poniedziałek", "wtorek", "środa", "czwartek", "piątek", "sobota", "niedziela"];

const overlaps = (a: Block, b: Block) => a.roomId === b.roomId && a.startTime < b.endTime && b.startTime < a.endTime;
const include = { specialist: { select: { name: true } }, room: { select: { name: true } } } as const;
const describe = (when: string, other: OtherBlock) =>
  `${when}: ${other.room?.name} ma też ${other.specialist.name} (${other.startTime}–${other.endTime})`;

export async function weeklyRoomWarnings(specialistId: string, blocks: (Block & { weekday: number })[]) {
  const roomIds = blocks.flatMap((b) => (b.roomId ? [b.roomId] : []));
  if (!roomIds.length) return [];
  const others = await prisma.specialistWorkDay.findMany({
    where: { specialistId: { not: specialistId }, roomId: { in: roomIds }, specialist: { isArchived: false } },
    include,
  });
  return blocks.flatMap((block) =>
    others
      .filter((o) => o.weekday === block.weekday && overlaps(block, o))
      .map((o) => describe(WEEKDAYS[block.weekday], o)),
  );
}

export async function customDayRoomWarnings(specialistId: string, dates: string[], blocks: Block[]) {
  const roomIds = blocks.flatMap((b) => (b.roomId ? [b.roomId] : []));
  if (!roomIds.length) return [];
  const days = dates.map((d) => new Date(`${d}T00:00:00.000Z`));
  const [custom, weekly, overridden] = await Promise.all([
    prisma.specialistCustomWorkDay.findMany({
      where: { specialistId: { not: specialistId }, date: { in: days }, roomId: { in: roomIds }, specialist: { isArchived: false } },
      include,
    }),
    prisma.specialistWorkDay.findMany({
      where: { specialistId: { not: specialistId }, roomId: { in: roomIds }, specialist: { isArchived: false } },
      include,
    }),
    // Kto ma tego dnia grafik niestandardowy, temu tygodniowy nie obowiązuje.
    prisma.specialistCustomWorkDay.findMany({
      where: { specialistId: { not: specialistId }, date: { in: days } },
      select: { specialistId: true, date: true },
    }),
  ]);
  return dates.flatMap((date, index) => {
    const day = days[index];
    const weekday = (day.getUTCDay() + 6) % 7;
    const others = [
      ...custom.filter((o) => o.date.getTime() === day.getTime()),
      ...weekly.filter(
        (o) => o.weekday === weekday && !overridden.some((x) => x.specialistId === o.specialistId && x.date.getTime() === day.getTime()),
      ),
    ];
    return blocks.flatMap((block) => others.filter((o) => overlaps(block, o)).map((o) => describe(date, o)));
  });
}
