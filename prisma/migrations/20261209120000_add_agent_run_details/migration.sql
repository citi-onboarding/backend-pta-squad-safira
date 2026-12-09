-- AlterTable
ALTER TABLE "ExecucaoAgente" ADD COLUMN     "modelo" TEXT,
ADD COLUMN     "tentativas" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "tokensEntrada" INTEGER,
ADD COLUMN     "tokensSaida" INTEGER;
