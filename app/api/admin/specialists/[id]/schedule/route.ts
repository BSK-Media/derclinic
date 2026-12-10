import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireAuth, requireStrictRole } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { blocksProblem } from "@/lib/rooms";
import { syncSpecialistRooms } from "@/lib/rooms-server";
import { customDayRoomWarnings, weeklyRoomWarnings } from "@/lib/schedule-room-warnings";

const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

const RoomId = z.string().min(1).nullable().optional();

const WorkDaysSchema = z.object({
  workDays: z
    .array(
      z.object({
        weekday: z.number().int().min(0).max(6),
        startTime: z.string().regex(TIME_REGEX, "Niepoprawna godzina rozpoczęcia"),
        endTime: z.string().regex(TIME_REGEX, "Niepoprawna godzina zakończenia"),
        roomId: RoomId,
      }),
    )
    .max(42),
});

const TimeOffSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Niepoprawna data"),
  allDay: z.boolean(),
  startTime: z.string().regex(TIME_REGEX).optional().nullable(),
  endTime: z.string().regex(TIME_REGEX).optional().nullable(),
  note: z.string().trim().max(300).optional().nullable(),
});

const CustomWorkDaysSchema = z.object({
  action: z.literal("CREATE_CUSTOM_WORK_DAYS"),
  dates: z
    .array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Niepoprawna data"))
    .min(1, "Wybierz co najmniej jeden dzień")
    .max(366),
  blocks: z
    .array(
      z.object({
        startTime: z.string().regex(TIME_REGEX, "Niepoprawna godzina rozpoczęcia"),
        endTime: z.string().regex(TIME_REGEX, "Niepoprawna godzina zakończenia"),
        roomId: RoomId,
      }),
    )
    .min(1)
    .max(6),
});

const TimeOffDaysSchema = z.object({
  action: z.literal("CREATE_TIME_OFF_DAYS"),
  dates: z
    .array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Niepoprawna data"))
    .min(1, "Wybierz co najmniej jeden dzień")
    .max(366),
  note: z.string().trim().max(300).optional().nullable(),
});

async function ensureSpecialist(id: string, locationScopeId: string | null) {
  const specialist = await prisma.user.findFirst({
    where: { id, ...(locationScopeId ? { locationId: locationScopeId } : {}) },
    select: { id: true, role: true, name: true, locationId: true },
  });
  if (!specialist || specialist.role !== "SPECIALIST") return null;
  return specialist;
}

// Gabinety w blokach muszą należeć do lokalizacji specjalisty.
async function roomsBelong(locationId: string, blocks: { roomId?: string | null }[]) {
  const ids = [...new Set(blocks.flatMap((b) => (b.roomId ? [b.roomId] : [])))];
  if (!ids.length) return true;
  return (await prisma.room.count({ where: { id: { in: ids }, locationId } })) === ids.length;
}

// GET — wzorzec tygodniowy + lista wolnych (opcjonalnie zawężona zakresem dat)
export async function GET(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = requireStrictRole(user!.role, ["ADMIN", "MANAGER", "RECEPTION"]);
  if (deny) return deny;

  const specialist = await ensureSpecialist(params.id, user!.locationScopeId);
  if (!specialist) {
    return NextResponse.json({ ok: false, message: "Nie znaleziono specjalisty" }, { status: 404 });
  }

  const url = new URL(req.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  const dateFilter =
    from && to ? { gte: new Date(`${from}T00:00:00`), lte: new Date(`${to}T23:59:59`) } : undefined;

  const [workDays, customWorkDays, timeOffs, rooms] = await Promise.all([
    prisma.specialistWorkDay.findMany({
      where: { specialistId: params.id },
      orderBy: [{ weekday: "asc" }, { startTime: "asc" }],
    }),
    prisma.specialistCustomWorkDay.findMany({
      where: { specialistId: params.id, ...(dateFilter ? { date: dateFilter } : {}) },
      orderBy: [{ date: "asc" }, { startTime: "asc" }],
    }),
    prisma.specialistTimeOff.findMany({
      where: { specialistId: params.id, ...(dateFilter ? { date: dateFilter } : {}) },
      orderBy: [{ date: "asc" }, { startTime: "asc" }],
    }),
    prisma.room.findMany({
      where: { locationId: specialist.locationId, isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ]);

  return NextResponse.json({ ok: true, workDays, customWorkDays, timeOffs, rooms });
}

// PUT — zapis tygodniowego wzorca pracy (zastępuje poprzedni w całości)
export async function PUT(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = requireStrictRole(user!.role, ["ADMIN", "MANAGER", "RECEPTION"]);
  if (deny) return deny;

  const specialist = await ensureSpecialist(params.id, user!.locationScopeId);
  if (!specialist) {
    return NextResponse.json({ ok: false, message: "Nie znaleziono specjalisty" }, { status: 404 });
  }

  const json = await req.json().catch(() => null);
  const parsed = WorkDaysSchema.safeParse(json);
  if (!parsed.success)
    return NextResponse.json({ ok: false, message: "Niepoprawne dane" }, { status: 400 });

  for (let weekday = 0; weekday < 7; weekday += 1) {
    const problem = blocksProblem(parsed.data.workDays.filter((d) => d.weekday === weekday));
    if (problem) {
      return NextResponse.json({ ok: false, message: `Grafik tygodniowy: ${problem}` }, { status: 400 });
    }
  }
  if (!(await roomsBelong(specialist.locationId, parsed.data.workDays))) {
    return NextResponse.json({ ok: false, message: "Wybrany gabinet nie należy do lokalizacji specjalisty" }, { status: 400 });
  }

  await prisma.$transaction([
    prisma.specialistWorkDay.deleteMany({ where: { specialistId: params.id } }),
    prisma.specialistWorkDay.createMany({
      data: parsed.data.workDays.map((day) => ({
        specialistId: params.id,
        weekday: day.weekday,
        startTime: day.startTime,
        endTime: day.endTime,
        roomId: day.roomId ?? null,
      })),
    }),
  ]);
  await syncSpecialistRooms(params.id);

  await logAudit({
    actorId: user!.id,
    action: "UPDATE",
    entity: "SpecialistWorkDay",
    entityId: params.id,
    data: { workDays: parsed.data.workDays },
  });

  const workDays = await prisma.specialistWorkDay.findMany({
    where: { specialistId: params.id },
    orderBy: [{ weekday: "asc" }, { startTime: "asc" }],
  });

  const warnings = await weeklyRoomWarnings(params.id, parsed.data.workDays);
  return NextResponse.json({ ok: true, workDays, warnings });
}

// POST — dodanie niestandardowych dni pracy albo dnia/godzin wolnych
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = requireStrictRole(user!.role, ["ADMIN", "MANAGER", "RECEPTION"]);
  if (deny) return deny;

  const specialist = await ensureSpecialist(params.id, user!.locationScopeId);
  if (!specialist) {
    return NextResponse.json({ ok: false, message: "Nie znaleziono specjalisty" }, { status: 404 });
  }

  const json = await req.json().catch(() => null);

  if (json?.action === "CREATE_CUSTOM_WORK_DAYS") {
    const parsed = CustomWorkDaysSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, message: parsed.error.issues[0]?.message || "Niepoprawne dane" },
        { status: 400 },
      );
    }
    const problem = blocksProblem(parsed.data.blocks);
    if (problem) {
      return NextResponse.json({ ok: false, message: `Niestandardowe dni: ${problem}` }, { status: 400 });
    }
    if (!(await roomsBelong(specialist.locationId, parsed.data.blocks))) {
      return NextResponse.json({ ok: false, message: "Wybrany gabinet nie należy do lokalizacji specjalisty" }, { status: 400 });
    }

    const dates = [...new Set(parsed.data.dates)];
    const days = dates.map((date) => new Date(`${date}T00:00:00.000Z`));
    // Zapis zastępuje wszystkie bloki wybranych dni.
    await prisma.$transaction([
      prisma.specialistCustomWorkDay.deleteMany({ where: { specialistId: params.id, date: { in: days } } }),
      prisma.specialistCustomWorkDay.createMany({
        data: days.flatMap((date) =>
          parsed.data.blocks.map((block) => ({
            specialistId: params.id,
            date,
            startTime: block.startTime,
            endTime: block.endTime,
            roomId: block.roomId ?? null,
          })),
        ),
      }),
    ]);
    await syncSpecialistRooms(params.id);

    await logAudit({
      actorId: user!.id,
      action: "UPDATE",
      entity: "SpecialistCustomWorkDay",
      entityId: params.id,
      data: { dates, blocks: parsed.data.blocks },
    });

    const warnings = await customDayRoomWarnings(params.id, dates, parsed.data.blocks);
    return NextResponse.json({ ok: true, warnings });
  }

  if (json?.action === "CREATE_TIME_OFF_DAYS") {
    const parsed = TimeOffDaysSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, message: parsed.error.issues[0]?.message || "Niepoprawne dane" },
        { status: 400 },
      );
    }

    const dates = [...new Set(parsed.data.dates)];
    const normalizedDates = dates.map((date) => new Date(`${date}T00:00:00.000Z`));
    const existingDays = await prisma.specialistTimeOff.findMany({
      where: {
        specialistId: params.id,
        allDay: true,
        date: { in: normalizedDates },
      },
      select: { date: true },
    });
    const existingDateKeys = new Set(
      existingDays.map((day) => day.date.toISOString().slice(0, 10)),
    );
    const datesToCreate = dates.filter((date) => !existingDateKeys.has(date));

    if (datesToCreate.length > 0) {
      await prisma.specialistTimeOff.createMany({
        data: datesToCreate.map((date) => ({
          specialistId: params.id,
          date: new Date(`${date}T00:00:00.000Z`),
          allDay: true,
          startTime: null,
          endTime: null,
          note: parsed.data.note || null,
        })),
      });

      await logAudit({
        actorId: user!.id,
        action: "CREATE",
        entity: "SpecialistTimeOff",
        entityId: params.id,
        data: {
          specialistId: params.id,
          dates: datesToCreate,
          allDay: true,
          note: parsed.data.note || null,
        },
      });
    }

    return NextResponse.json({
      ok: true,
      addedCount: datesToCreate.length,
      skippedCount: dates.length - datesToCreate.length,
    });
  }

  const parsed = TimeOffSchema.safeParse(json);
  if (!parsed.success)
    return NextResponse.json({ ok: false, message: "Niepoprawne dane" }, { status: 400 });

  if (!parsed.data.allDay) {
    if (!parsed.data.startTime || !parsed.data.endTime) {
      return NextResponse.json(
        { ok: false, message: "Dla wolnych godzin podaj godzinę od i do" },
        { status: 400 },
      );
    }
    if (parsed.data.endTime <= parsed.data.startTime) {
      return NextResponse.json(
        { ok: false, message: "Godzina zakończenia musi być późniejsza niż rozpoczęcia" },
        { status: 400 },
      );
    }
  }

  const timeOff = await prisma.specialistTimeOff.create({
    data: {
      specialistId: params.id,
      date: new Date(`${parsed.data.date}T00:00:00`),
      allDay: parsed.data.allDay,
      startTime: parsed.data.allDay ? null : parsed.data.startTime,
      endTime: parsed.data.allDay ? null : parsed.data.endTime,
      note: parsed.data.note || null,
    },
  });

  await logAudit({
    actorId: user!.id,
    action: "CREATE",
    entity: "SpecialistTimeOff",
    entityId: timeOff.id,
    data: { specialistId: params.id, ...parsed.data },
  });

  return NextResponse.json({ ok: true, timeOff });
}

// DELETE — usunięcie wpisu wolnego albo niestandardowego dnia pracy
export async function DELETE(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = requireStrictRole(user!.role, ["ADMIN", "MANAGER", "RECEPTION"]);
  if (deny) return deny;

  const url = new URL(req.url);
  const customWorkDayId = url.searchParams.get("customWorkDayId");
  if (customWorkDayId) {
    const customWorkDay = await prisma.specialistCustomWorkDay.findUnique({
      where: { id: customWorkDayId },
    });
    if (!customWorkDay || customWorkDay.specialistId !== params.id) {
      return NextResponse.json({ ok: false, message: "Nie znaleziono wpisu" }, { status: 404 });
    }

    await prisma.specialistCustomWorkDay.delete({ where: { id: customWorkDayId } });
    await syncSpecialistRooms(params.id);

    await logAudit({
      actorId: user!.id,
      action: "DELETE",
      entity: "SpecialistCustomWorkDay",
      entityId: customWorkDayId,
      data: { specialistId: params.id, date: customWorkDay.date },
    });

    return NextResponse.json({ ok: true });
  }

  const timeOffId = url.searchParams.get("timeOffId");
  if (!timeOffId) {
    return NextResponse.json({ ok: false, message: "Brak identyfikatora wpisu" }, { status: 400 });
  }

  const timeOff = await prisma.specialistTimeOff.findUnique({ where: { id: timeOffId } });
  if (!timeOff || timeOff.specialistId !== params.id) {
    return NextResponse.json({ ok: false, message: "Nie znaleziono wpisu" }, { status: 404 });
  }

  await prisma.specialistTimeOff.delete({ where: { id: timeOffId } });

  await logAudit({
    actorId: user!.id,
    action: "DELETE",
    entity: "SpecialistTimeOff",
    entityId: timeOffId,
    data: { specialistId: params.id, date: timeOff.date, allDay: timeOff.allDay },
  });

  return NextResponse.json({ ok: true });
}
