-- AlterTable
-- A null call count means unknown: executions recorded before IA-05.
ALTER TABLE "ExecucaoAgente" ADD COLUMN     "modelo" TEXT,
ADD COLUMN     "tentativas" INTEGER,
ADD COLUMN     "tokensEntrada" INTEGER,
ADD COLUMN     "tokensSaida" INTEGER;
