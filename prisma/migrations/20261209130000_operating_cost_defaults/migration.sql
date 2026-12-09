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
