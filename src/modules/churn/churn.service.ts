import {
  churnSnapshot,
  customerHistories,
  effectiveSpreadsheetPaymentCutoff,
} from "../../shared/churn/churn-features.js";
import {
  checkChurnCoverage,
  receivableSyncVersion,
} from "../../shared/churn/churn-source.js";
import { VERSAO_MODELO_SEED } from "../../shared/churn/model-version.js";
import {
  type ChurnModel,
  type ChurnScore,
  scoreChurn,
} from "../../shared/churn/score.js";
import { businessDate } from "../../shared/credit/business-date.js";
import type { ChurnRepository, ChurnTransaction } from "./churn.repository.js";

const FRESHNESS_MS = 6 * 24 * 60 * 60 * 1000;

interface RecalculateChurnOptions {
  repository: ChurnRepository;
  model: ChurnModel;
  now?: () => Date;
  logger?: {
    info: (fields: object, message: string) => void;
    warn: (fields: object, message: string) => void;
  };
}

function scoreSnapshot(
  snapshot: ReturnType<typeof churnSnapshot>,
  model: ChurnModel,
): ChurnScore {
  switch (snapshot.kind) {
    case "no-purchase":
      return {
        faixa: "BAIXO",
        probabilidade: 0,
        motivoPrincipal: "Ainda não há compras para calcular o risco.",
      };
    case "inactive":
      return {
        faixa: "ALTO",
        probabilidade: 1,
        motivoPrincipal: `Está há ${String(snapshot.recency)} dias sem comprar.`,
      };
    case "modeled":
      return scoreChurn(snapshot.features, model);
  }
}

async function calculateBatch(
  transaction: ChurnTransaction,
  model: ChurnModel,
  calculadoEm: Date,
) {
  const latest = await transaction.findLatestCalculation(VERSAO_MODELO_SEED);
  if (latest && calculadoEm.getTime() - latest.getTime() < FRESHNESS_MS) {
    return { status: "recent" } as const;
  }

  const coverageRuns = await transaction.readCoverageRuns();
  const coverage = checkChurnCoverage(coverageRuns, { now: calculadoEm });
  if (!coverage.ready) {
    return {
      status: "incomplete-coverage",
      reason: coverage.reason,
    } as const;
  }

  const cutoff = businessDate(calculadoEm);
  const sourceVersion = receivableSyncVersion(coverageRuns);
  const { clientes, titulos, spreadsheetPaymentCutoff } =
    await transaction.readScoringSource(cutoff);
  if (
    sourceVersion !==
    receivableSyncVersion(await transaction.readCoverageRuns())
  ) {
    return {
      status: "incomplete-coverage",
      reason: "receivable-sync-changed",
    } as const;
  }
  const histories = customerHistories(titulos, spreadsheetPaymentCutoff);
  const rows = clientes.map((customer) => ({
    ...scoreSnapshot(
      churnSnapshot(customer, histories.get(customer.id), cutoff),
      model,
    ),
    clienteId: customer.id,
    calculadoEm,
    versaoModelo: model.version,
  }));
  if (rows.length > 0) await transaction.saveScores(rows);
  return {
    status: "completed",
    rows: rows.length,
    paymentLimit: effectiveSpreadsheetPaymentCutoff(
      spreadsheetPaymentCutoff,
      cutoff,
    ),
  } as const;
}

export async function recalculateChurnRisk({
  repository,
  model,
  now = () => new Date(),
  logger,
}: RecalculateChurnOptions) {
  const result = await repository.withScoringTransaction((transaction) =>
    calculateBatch(transaction, model, now()),
  );

  if (result.status === "incomplete-coverage") {
    logger?.warn({ reason: result.reason }, "Churn calculation skipped");
  } else if (result.status === "recent") {
    logger?.info({ reason: "recent-calculation" }, "Churn calculation skipped");
  } else {
    if (result.paymentLimit !== null) {
      logger?.info(
        { spreadsheetPaymentCutoff: result.paymentLimit },
        "Churn spreadsheet payment limit applied",
      );
    }
    logger?.info({ rows: result.rows }, "Churn calculation completed");
    return { status: result.status, rows: result.rows } as const;
  }
  return result;
}
