import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAuth, requireStrictRole, scopedLocationWhere } from "@/lib/api-helpers";

// Lista propozycji blokad czekających na decyzję pracownika (w zakresie jego lokalizacji).
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  const deny = requireStrictRole(user!.role, ["ADMIN", "MANAGER", "RECEPTION"]);
  if (deny) return deny;

  const rows = await prisma.patientBookingBlock.findMany({
    where: { status: "PROPOSED", patient: scopedLocationWhere(user!) },
    orderBy: { createdAt: "desc" },
    take: 200,
    include: { patient: { select: { id: true, name: true, phone: true } } },
  });
  return NextResponse.json({
    ok: true,
    proposals: rows.map((row) => ({
      id: row.id,
      createdAt: row.createdAt,
      reason: row.reason,
      triggers: row.triggers,
      patient: { id: row.patient.id, name: row.patient.name, phone: row.patient.phone },
    })),
  });
}
