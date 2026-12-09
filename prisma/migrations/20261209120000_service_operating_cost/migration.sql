-- Koszt eksploatacji zabiegu (grosze): stała kwota doliczana do kosztów wizyty (rozliczenia specjalistów i analityka).
-- operatingCostAtUse: kwota zapisana na wizycie, żeby późniejsza zmiana w usłudze nie zmieniała historii (null = bieżąca z usługi).
ALTER TABLE "Service" ADD COLUMN "operatingCost" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Appointment" ADD COLUMN "operatingCostAtUse" INTEGER;
