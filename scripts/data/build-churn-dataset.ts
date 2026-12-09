import {
  addCalendarDays,
  churnSnapshot,
  customerHistories,
  monthStart,
  type ChurnCustomer,
  type ChurnFeatures,
  type ChurnReceivable,
  type CustomerHistory,
} from "../../src/shared/churn/churn-features.js";
import policy from "../../src/shared/churn/churn-policy.json" with { type: "json" };
import { diasSemComprarParaAlerta } from "../../src/shared/churn/churn-window.js";
import { daysBetween } from "../../src/shared/credit/business-date.js";

const BASELINE_DAYS = 60;
const REGULAR_LOSS_DAYS = diasSemComprarParaAlerta("");
export const PRD_REFERENCE_START = "2025-01-01";
const PRD_END = "2026-09-30";

export interface ChurnDatasetInput {
  clientes: readonly ChurnCustomer[];
  titulos: readonly ChurnReceivable[];
  spreadsheetPaymentCutoff: string | null;
  coberturaInicio: string;
  coberturaFim: string;
}

export interface ChurnDatasetRow extends ChurnFeatures {
  clienteId: string;
  dataCorte: string;
  segmento: string;
  uf: string;
  regraMaisDe60Dias: number;
  rotulo: number;
}

function monthlyCutoffs(start: string, end: string): string[] {
  const firstMonth = start.endsWith("-01") ? start : monthStart(start, 1);
  const cutoffs: string[] = [];
  for (let month = monthStart(firstMonth, 5); ; month = monthStart(month, 1)) {
    const cutoff = addCalendarDays(monthStart(month, 1), -1);
    if (addCalendarDays(cutoff, REGULAR_LOSS_DAYS) > end) break;
    cutoffs.push(cutoff);
  }
  return cutoffs;
}

function datasetPartition(cutoff: string) {
  if (cutoff >= policy.trainingStart && cutoff <= policy.trainingEnd) {
    return "training";
  }
  if (cutoff >= policy.validationStart && cutoff <= policy.validationEnd) {
    return "validation";
  }
  return "excluded";
}

function missesRepurchaseDeadline(
  nextPurchase: string | undefined,
  deadline: string,
): boolean {
  return nextPurchase === undefined || nextPurchase > deadline;
}

function reconcilePrd(
  histories: ReadonlyMap<string, CustomerHistory>,
  start: string,
  end: string,
) {
  if (end < PRD_END || start > PRD_END) return null;

  let clientesNoPeriodo = 0;
  let clientesEm30Setembro = 0;
  for (const { purchases } of histories.values()) {
    const observed = purchases.filter(({ issue }) => issue <= PRD_END);
    if (
      observed.some(({ issue }, index) => {
        const threshold = addCalendarDays(issue, REGULAR_LOSS_DAYS);
        const next = observed[index + 1];
        return (
          threshold >= PRD_REFERENCE_START &&
          threshold <= PRD_END &&
          missesRepurchaseDeadline(next?.issue, threshold)
        );
      })
    ) {
      clientesNoPeriodo += 1;
    }
    const last = observed.at(-1);
    if (last && daysBetween(last.issue, PRD_END) >= REGULAR_LOSS_DAYS) {
      clientesEm30Setembro += 1;
    }
  }
  return { clientesNoPeriodo, clientesEm30Setembro };
}

export function buildChurnDataset(input: ChurnDatasetInput) {
  const histories = customerHistories(
    input.titulos.filter(
      ({ emissao }) =>
        emissao >= input.coberturaInicio && emissao <= input.coberturaFim,
    ),
    input.spreadsheetPaymentCutoff,
  );
  const customers = input.clientes.toSorted((left, right) =>
    left.id.localeCompare(right.id),
  );
  const linhas: ChurnDatasetRow[] = [];
  const incompleteOutcomes = { training: 0, excluded: 0, validation: 0 };
  const porCorte = monthlyCutoffs(
    input.coberturaInicio,
    input.coberturaFim,
  ).map((dataCorte) => {
    const partition = datasetPartition(dataCorte);
    const observationEnd =
      partition === "training" &&
      policy.trainingCoverageEnd < input.coberturaFim
        ? policy.trainingCoverageEnd
        : input.coberturaFim;
    const before = linhas.length;
    let positivos = 0;
    for (const customer of customers) {
      const snapshot = churnSnapshot(
        customer,
        histories.get(customer.id),
        dataCorte,
      );
      if (snapshot.kind !== "modeled") continue;
      const { features, lastPurchase, nextPurchase, lossDays } = snapshot;
      if (addCalendarDays(dataCorte, lossDays) > input.coberturaFim) {
        incompleteOutcomes[partition] += 1;
        continue;
      }
      const deadline = addCalendarDays(lastPurchase, lossDays);
      const observedDeadline =
        deadline < observationEnd ? deadline : observationEnd;
      const missedRepurchase = missesRepurchaseDeadline(
        nextPurchase,
        observedDeadline,
      );
      if (missedRepurchase && deadline > observationEnd) {
        incompleteOutcomes[partition] += 1;
        continue;
      }
      const rotulo = Number(missedRepurchase);
      linhas.push({
        clienteId: customer.id,
        dataCorte,
        ...features,
        regraMaisDe60Dias: Number(
          features.diasDesdeUltimaCompra > BASELINE_DAYS,
        ),
        rotulo,
      });
      positivos += rotulo;
    }
    return { dataCorte, linhas: linhas.length - before, positivos };
  });

  return {
    linhas,
    porCorte,
    incompleteOutcomes,
    conferenciaPrd: reconcilePrd(
      histories,
      input.coberturaInicio,
      input.coberturaFim,
    ),
  };
}
