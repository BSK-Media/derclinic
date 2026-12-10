"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { RoomsList } from "@/components/rooms-list";
import { RoomsOccupancy } from "@/components/rooms-occupancy";

export default function RoomsPage() {
  const [view, setView] = React.useState<"occupancy" | "list">("occupancy");
  const [locationId, setLocationId] = React.useState("");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Gabinety</h1>
        <div className="flex gap-2">
          <Button size="sm" variant={view === "occupancy" ? "default" : "outline"} onClick={() => setView("occupancy")}>
            Zajętość gabinetów
          </Button>
          <Button size="sm" variant={view === "list" ? "default" : "outline"} onClick={() => setView("list")}>
            Lista gabinetów
          </Button>
        </div>
      </div>
      {view === "occupancy" ? (
        <RoomsOccupancy locationId={locationId} onLocationChange={setLocationId} />
      ) : (
        <RoomsList locationId={locationId} onLocationChange={setLocationId} />
      )}
    </div>
  );
}
