-- Monitorowanie odwołań i przełożeń wizyt oraz blokady rezerwacji online.
CREATE TYPE "AppointmentChangeType" AS ENUM ('CANCELED', 'RESCHEDULED');
CREATE TYPE "ChangeInitiator" AS ENUM ('PATIENT', 'CLINIC');
CREATE TYPE "BookingBlockStatus" AS ENUM ('PROPOSED', 'ACTIVE', 'DISMISSED', 'LIFTED');

ALTER TABLE "Location" ADD COLUMN "phone" TEXT;
UPDATE "Location" SET "phone" = '570 070 750' WHERE "name" ILIKE '%Grodzisk%';

CREATE TABLE "AppointmentChangeEvent" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "patientId" TEXT NOT NULL,
    "appointmentId" TEXT NOT NULL,
    "type" "AppointmentChangeType" NOT NULL,
    "initiator" "ChangeInitiator" NOT NULL,
    "originalStartsAt" TIMESTAMP(3) NOT NULL,
    "newStartsAt" TIMESTAMP(3),
    "minutesBefore" INTEGER NOT NULL,
    "actorId" TEXT,
    CONSTRAINT "AppointmentChangeEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AppointmentChangeEvent_patientId_createdAt_idx" ON "AppointmentChangeEvent"("patientId", "createdAt");
CREATE INDEX "AppointmentChangeEvent_appointmentId_idx" ON "AppointmentChangeEvent"("appointmentId");
ALTER TABLE "AppointmentChangeEvent" ADD CONSTRAINT "AppointmentChangeEvent_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AppointmentChangeEvent" ADD CONSTRAINT "AppointmentChangeEvent_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "BookingBlockSettings" (
    "id" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "newCancel" INTEGER NOT NULL DEFAULT 2,
    "newResched" INTEGER NOT NULL DEFAULT 3,
    "newNoShow" INTEGER NOT NULL DEFAULT 1,
    "retCancel" INTEGER NOT NULL DEFAULT 3,
    "retResched" INTEGER NOT NULL DEFAULT 4,
    "retNoShow" INTEGER NOT NULL DEFAULT 2,
    "windowMonthsNew" INTEGER NOT NULL DEFAULT 12,
    "windowMonthsReturning" INTEGER NOT NULL DEFAULT 12,
    "cancelCountMode" TEXT NOT NULL DEFAULT 'ALL',
    "lateHours" INTEGER NOT NULL DEFAULT 24,
    CONSTRAINT "BookingBlockSettings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PatientBookingBlock" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "patientId" TEXT NOT NULL,
    "status" "BookingBlockStatus" NOT NULL,
    "reason" TEXT NOT NULL,
    "triggers" JSONB,
    "decidedAt" TIMESTAMP(3),
    "decidedById" TEXT,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "note" TEXT,
    "liftedAt" TIMESTAMP(3),
    "liftedById" TEXT,
    CONSTRAINT "PatientBookingBlock_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PatientBookingBlock_patientId_status_idx" ON "PatientBookingBlock"("patientId", "status");
CREATE INDEX "PatientBookingBlock_status_idx" ON "PatientBookingBlock"("status");
ALTER TABLE "PatientBookingBlock" ADD CONSTRAINT "PatientBookingBlock_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;
