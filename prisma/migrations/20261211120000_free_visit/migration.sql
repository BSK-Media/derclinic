-- Zabieg nieodpłatny / rozliczony poza systemem.
ALTER TABLE "Appointment" ADD COLUMN "freeReason" TEXT;
ALTER TABLE "Appointment" ADD COLUMN "freeNote" TEXT;
