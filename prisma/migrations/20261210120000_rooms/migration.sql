-- DropIndex
DROP INDEX "SpecialistWorkDay_specialistId_weekday_key";

-- DropIndex
DROP INDEX "SpecialistCustomWorkDay_specialistId_date_key";

-- AlterTable
ALTER TABLE "SpecialistWorkDay" ADD COLUMN     "roomId" TEXT;

-- AlterTable
ALTER TABLE "SpecialistCustomWorkDay" ADD COLUMN     "roomId" TEXT;

-- AlterTable
ALTER TABLE "Appointment" ADD COLUMN     "roomId" TEXT,
ADD COLUMN     "roomManual" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "BookingHold" ADD COLUMN     "roomId" TEXT;

-- CreateTable
CREATE TABLE "Room" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "locationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "openingHours" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "Room_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoomService" (
    "roomId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,

    CONSTRAINT "RoomService_pkey" PRIMARY KEY ("roomId","serviceId")
);

-- CreateIndex
CREATE UNIQUE INDEX "Room_locationId_name_key" ON "Room"("locationId", "name");

-- CreateIndex
CREATE INDEX "RoomService_serviceId_idx" ON "RoomService"("serviceId");

-- CreateIndex
CREATE UNIQUE INDEX "SpecialistWorkDay_specialistId_weekday_startTime_key" ON "SpecialistWorkDay"("specialistId", "weekday", "startTime");

-- CreateIndex
CREATE UNIQUE INDEX "SpecialistCustomWorkDay_specialistId_date_startTime_key" ON "SpecialistCustomWorkDay"("specialistId", "date", "startTime");

-- CreateIndex
CREATE INDEX "Appointment_roomId_startsAt_idx" ON "Appointment"("roomId", "startsAt");

-- AddForeignKey
ALTER TABLE "Room" ADD CONSTRAINT "Room_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomService" ADD CONSTRAINT "RoomService_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomService" ADD CONSTRAINT "RoomService_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpecialistWorkDay" ADD CONSTRAINT "SpecialistWorkDay_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpecialistCustomWorkDay" ADD CONSTRAINT "SpecialistCustomWorkDay_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE SET NULL ON UPDATE CASCADE;

