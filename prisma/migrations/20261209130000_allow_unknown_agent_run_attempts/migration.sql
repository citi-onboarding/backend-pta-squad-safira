-- A null call count means unknown: executions recorded before IA-05.
ALTER TABLE "ExecucaoAgente" ALTER COLUMN "tentativas" DROP DEFAULT,
ALTER COLUMN "tentativas" DROP NOT NULL;

-- The previous migration filled existing rows with 1. IA-05 never records one
-- call with a model for them. A database where IA-05 already ran also loses the
-- count of a run whose only call failed.
UPDATE "ExecucaoAgente" SET "tentativas" = NULL
WHERE "tentativas" = 1 AND "modelo" IS NULL AND "tokensEntrada" IS NULL;
