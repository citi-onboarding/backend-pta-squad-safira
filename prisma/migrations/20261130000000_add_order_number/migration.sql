-- Sequential order number shown on the screens (BACK-06). Additive: existing
-- rows get numbers from the new sequence.

-- AlterTable
ALTER TABLE "Pedido" ADD COLUMN "numero" SERIAL NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "Pedido_numero_key" ON "Pedido"("numero");
