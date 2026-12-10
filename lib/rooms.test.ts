import { describe, expect, it } from "vitest";
import { blockRoomAt, blocksProblem, pickFreeRoom, roomSupportsService, type RoomInfo } from "./rooms";
import { computeFreeSlots } from "./public-booking";

const allWeek = Array.from({ length: 7 }, (_, weekday) => ({ weekday, startTime: "08:00", endTime: "20:00" }));
const room = (id: string, serviceIds: string[] = []): RoomInfo => ({ id, name: id, isActive: true, openingHours: allWeek, serviceIds });
const rooms = [room("a"), room("b", ["laser"])];
const slot = { rooms, busy: [], weekday: 0, startMinutes: 600, endMinutes: 660 };

describe("usługi w gabinetach", () => {
  it("usługa przypisana do gabinetu idzie tylko tam, nieprzypisana — wszędzie", () => {
    expect(roomSupportsService(rooms[0], "laser", rooms)).toBe(false);
    expect(roomSupportsService(rooms[1], "laser", rooms)).toBe(true);
    expect(roomSupportsService(rooms[0], "botoks", rooms)).toBe(true);
  });
});

describe("dobór wolnego gabinetu", () => {
  it("bierze gabinet z grafiku, a gdy zajęty — inny pasujący", () => {
    expect(pickFreeRoom({ ...slot, serviceId: "botoks", preferredRoomId: "b" })).toBe("b");
    const busy = [{ roomId: "b", startMinutes: 630, endMinutes: 700 }];
    expect(pickFreeRoom({ ...slot, busy, serviceId: "botoks", preferredRoomId: "b" })).toBe("a");
    expect(pickFreeRoom({ ...slot, busy, serviceId: "laser" })).toBeNull();
  });
  it("wizyta stykająca się z inną nie koliduje, poza godzinami gabinetu nie ma miejsca", () => {
    const busy = [{ roomId: "a", startMinutes: 540, endMinutes: 600 }];
    expect(pickFreeRoom({ ...slot, busy, serviceId: null })).toBe("a");
    expect(pickFreeRoom({ ...slot, serviceId: null, startMinutes: 1170, endMinutes: 1230 })).toBeNull();
  });
});

describe("bloki grafiku", () => {
  const blocks = [
    { weekday: 0, startTime: "08:00", endTime: "12:00", roomId: "a" },
    { weekday: 0, startTime: "12:00", endTime: "14:00", roomId: "b" },
    { weekday: 0, startTime: "16:00", endTime: "17:00", roomId: null },
  ];
  it("wskazuje gabinet bloku, w którym zaczyna się wizyta", () => {
    expect(blockRoomAt(blocks, 11 * 60 + 45)).toBe("a");
    expect(blockRoomAt(blocks, 12 * 60)).toBe("b");
    expect(blockRoomAt(blocks, 15 * 60)).toBeNull();
  });
  it("odrzuca nakładające się bloki", () => {
    expect(blocksProblem(blocks)).toBeNull();
    expect(blocksProblem([{ startTime: "08:00", endTime: "12:00" }, { startTime: "11:00", endTime: "13:00" }])).not.toBeNull();
  });
  it("łączy stykające się bloki i omija przerwę między nimi", () => {
    // 2026-10-12 to poniedziałek.
    const slots = computeFreeSlots({
      year: 2026,
      month: 10,
      day: 12,
      durationMin: 60,
      stepMin: 60,
      workDays: blocks,
      customWorkDays: [],
      timeOffs: [],
      busyRanges: [],
    });
    expect(slots).toEqual(["08:00", "09:00", "10:00", "11:00", "12:00", "13:00", "16:00"]);
  });
});
