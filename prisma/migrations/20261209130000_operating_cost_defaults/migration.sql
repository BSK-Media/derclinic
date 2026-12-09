-- Domyślne koszty eksploatacji zabiegów (grosze), zgłoszone przez klinikę:
--  * chirurgiczne i laserowe usuwanie zmian skórnych: 50 zł za zabieg,
--  * laser tułowy (każdy zabieg tej kategorii): 150 zł za zabieg.
-- Aktualizujemy tylko usługi, które nie mają jeszcze ustawionego kosztu (0), więc nie nadpisujemy ręcznych zmian.
-- Wzorce z „%” zamiast polskich liter, żeby dopasowanie nie zależało od diakrytyków ani wielkości liter.
UPDATE "Service"
SET "operatingCost" = 5000
WHERE "operatingCost" = 0
  AND (
    "name" ILIKE 'chirurgiczne usuni%zmian%sk%rn%'
    OR "name" ILIKE 'laserowe usuni%zmian%sk%rn%'
    OR "name" ILIKE 'chirurgiczne usuwanie zmian%sk%rn%'
    OR "name" ILIKE 'laserowe usuwanie zmian%sk%rn%'
  );

UPDATE "Service"
SET "operatingCost" = 15000
WHERE "operatingCost" = 0
  AND ("name" ILIKE 'laser tu%owy%' OR "category" ILIKE 'laser tu%owy%');

-- Koszty obowiązują od 1 listopada 2026 (czasu warszawskiego = 2026-10-31 23:00 UTC): wizyty wcześniejsze zachowują
-- koszt 0 zapisany na wizycie, więc dotychczasowe rozliczenia i analityka się nie zmieniają.
UPDATE "Appointment" AS a
SET "operatingCostAtUse" = 0
FROM "Service" AS s
WHERE a."serviceId" = s."id"
  AND s."operatingCost" > 0
  AND a."operatingCostAtUse" IS NULL
  AND a."startsAt" < TIMESTAMP '2026-10-31 23:00:00';
