-- Kod z e-maila do połączenia konta pacjenta z wcześniejszymi kartami gościa.
CREATE TABLE "PatientLinkCode" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "patientId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "guestPatientIds" TEXT[],

    CONSTRAINT "PatientLinkCode_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PatientLinkCode_patientId_key" ON "PatientLinkCode"("patientId");

ALTER TABLE "PatientLinkCode" ADD CONSTRAINT "PatientLinkCode_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;
