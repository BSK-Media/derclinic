-- Minimalny stan produktu w magazynie (alert „Braki magazynowe”).
CREATE TABLE "StockMinimum" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "quantity" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "StockMinimum_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StockMinimum_productId_warehouseId_key" ON "StockMinimum"("productId", "warehouseId");
CREATE INDEX "StockMinimum_warehouseId_idx" ON "StockMinimum"("warehouseId");

ALTER TABLE "StockMinimum" ADD CONSTRAINT "StockMinimum_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StockMinimum" ADD CONSTRAINT "StockMinimum_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "Warehouse"("id") ON DELETE CASCADE ON UPDATE CASCADE;
