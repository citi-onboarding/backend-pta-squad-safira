-- Position of each order line in the request that set the items (BACK-06).
-- Additive: existing lines get 0 and keep the product order as a tie-break.

-- AlterTable
ALTER TABLE "ItemPedido" ADD COLUMN "posicao" INTEGER NOT NULL DEFAULT 0;
