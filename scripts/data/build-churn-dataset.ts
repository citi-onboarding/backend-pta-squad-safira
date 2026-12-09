import { diasSemComprarParaAlerta } from "../../src/shared/churn/churn-window.js";
import { daysBetween } from "../../src/shared/credit/business-date.js";

// The shortest churn window (regular clients) and the PRD's own definition,
// which the published counts use for every segment.
const CHURN_DAYS = 90;
const BASELINE_DAYS = 60;
const YEAR_DAYS = 365;
export const PRD_REFERENCE_START = "2025-01-01";
const PRD_END = "2026-09-30";
const STATUS_SEGMENT = /^(?:cliente\s+)?(?:inativ[oa]|bloquead[oa])$/iu;

export interface ChurnReceivable {
  clienteId: string;
  pedidoErp: string;
  emissao: string;
  vencimento: string;
  pagamento: string | null;
  valorCentavos: number;
}

interface ChurnCustomer {
  id: string;
  segmento: string;
  uf: string;
}

export interface ChurnDatasetInput {
  clientes: readonly ChurnCustomer[];
  titulos: readonly ChurnReceivable[];
  coberturaInicio: string;
  coberturaFim: string;
}

export interface ChurnDatasetRow {
  clienteId: string;
  dataCorte: string;
  diasDesdeUltimaCompra: number;
  compras90Dias: number;
  compras180Dias: number;
  compras365Dias: number;
  variacaoFaturamentoPct: number | null;
  ticketMedioCentavos: number;
  intervaloMedioDias: number | null;
  percentualTitulosPagosComAtraso: number | null;
  diasMediosAtraso: number | null;
  valorVencidoCentavos: number;
  segmento: string;
  uf: string;
  regraMaisDe60Dias: number;
  rotulo: number;
}

interface Purchase {
  pedidoErp: string;
  issue: string;
}

interface CustomerHistory {
  titles: ChurnReceivable[];
  purchases: Purchase[];
}

export function addCalendarDays(day: string, offset: number): string {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function windowStart(cutoff: string, days: number): string {
  return addCalendarDays(cutoff, 1 - days);
}

function monthStart(day: string, offset: number): string {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 10);
}

function monthlyCutoffs(start: string, end: string): string[] {
  const firstMonth = start.endsWith("-01") ? start : monthStart(start, 1);
  const cutoffs: string[] = [];
  for (let month = monthStart(firstMonth, 5); ; month = monthStart(month, 1)) {
    const cutoff = addCalendarDays(monthStart(month, 1), -1);
    if (addCalendarDays(cutoff, CHURN_DAYS) > end) break;
    cutoffs.push(cutoff);
  }
  return cutoffs;
}

function customerHistories(
  input: ChurnDatasetInput,
): Map<string, CustomerHistory> {
  const histories = new Map<string, CustomerHistory>();
  const grouped = new Map<string, ChurnReceivable[]>();
  for (const title of input.titulos) {
    if (
      title.emissao < input.coberturaInicio ||
      title.emissao > input.coberturaFim
    ) {
      continue;
    }
    const existing = grouped.get(title.clienteId);
    if (existing) existing.push(title);
    else grouped.set(title.clienteId, [title]);
  }

  for (const [id, titles] of grouped) {
    const byOrder = new Map<string, string>();
    for (const title of titles) {
      const firstIssue = byOrder.get(title.pedidoErp);
      if (firstIssue === undefined || title.emissao < firstIssue) {
        byOrder.set(title.pedidoErp, title.emissao);
      }
    }
    const purchases = Array.from(byOrder, ([pedidoErp, issue]) => ({
      pedidoErp,
      issue,
    }));
    purchases.sort((left, right) => left.issue.localeCompare(right.issue));
    histories.set(id, { titles, purchases });
  }
  return histories;
}

function purchaseFeatures(
  visible: readonly ChurnReceivable[],
  purchases: readonly Purchase[],
  cutoff: string,
) {
  const first90 = windowStart(cutoff, CHURN_DAYS);
  const first180 = windowStart(cutoff, 180);
  const firstYear = windowStart(cutoff, YEAR_DAYS);
  const recentRevenueStart = monthStart(cutoff, -2);
  const priorRevenueStart = monthStart(cutoff, -5);
  const year = purchases.filter(({ issue }) => issue >= firstYear);
  const yearKeys = new Set(year.map(({ pedidoErp }) => pedidoErp));

  let recentRevenue = 0;
  let priorRevenue = 0;
  let ticketTotal = 0;
  for (const title of visible) {
    if (title.emissao >= recentRevenueStart) {
      recentRevenue += title.valorCentavos;
    } else if (title.emissao >= priorRevenueStart) {
      priorRevenue += title.valorCentavos;
    }
    if (yearKeys.has(title.pedidoErp)) {
      ticketTotal += title.valorCentavos;
    }
  }

  const firstPurchase = year[0]?.issue;
  const lastPurchase = year.at(-1)?.issue;
  return {
    compras90Dias: year.filter(({ issue }) => issue >= first90).length,
    compras180Dias: year.filter(({ issue }) => issue >= first180).length,
    compras365Dias: year.length,
    variacaoFaturamentoPct:
      priorRevenue === 0
        ? null
        : ((recentRevenue - priorRevenue) / priorRevenue) * 100,
    ticketMedioCentavos: Math.round(ticketTotal / year.length),
    intervaloMedioDias:
      year.length > 1 &&
      firstPurchase !== undefined &&
      lastPurchase !== undefined
        ? daysBetween(firstPurchase, lastPurchase) / (year.length - 1)
        : null,
  };
}

function paymentFeatures(visible: readonly ChurnReceivable[], cutoff: string) {
  const firstYear = windowStart(cutoff, YEAR_DAYS);
  let paid = 0;
  let late = 0;
  let lateDays = 0;
  let overdueCentavos = 0;

  for (const title of visible) {
    const payment = title.pagamento;
    if (payment === null || payment > cutoff) {
      if (title.vencimento < cutoff) overdueCentavos += title.valorCentavos;
      continue;
    }
    if (payment >= firstYear) {
      paid += 1;
      const delay = daysBetween(title.vencimento, payment);
      if (delay > 0) {
        late += 1;
        lateDays += delay;
      }
    }
  }

  return {
    percentualTitulosPagosComAtraso: paid === 0 ? null : (late / paid) * 100,
    diasMediosAtraso: late === 0 ? null : lateDays / late,
    valorVencidoCentavos: overdueCentavos,
  };
}

function snapshot(
  customer: ChurnCustomer,
  history: CustomerHistory,
  cutoff: string,
  coberturaFim: string,
): ChurnDatasetRow | null {
  const churnDays = diasSemComprarParaAlerta(customer.segmento);
  // A label needs the whole window observed after the cutoff.
  if (addCalendarDays(cutoff, churnDays) > coberturaFim) return null;

  const index = history.purchases.findLastIndex(({ issue }) => issue <= cutoff);
  const last = history.purchases[index];
  if (!last) return null;

  const recency = daysBetween(last.issue, cutoff);
  if (recency >= churnDays) return null;

  const next = history.purchases[index + 1];
  const visible = history.titles.filter(({ emissao }) => emissao <= cutoff);
  const segmento = customer.segmento.trim();

  return {
    clienteId: customer.id,
    dataCorte: cutoff,
    diasDesdeUltimaCompra: recency,
    ...purchaseFeatures(visible, history.purchases.slice(0, index + 1), cutoff),
    ...paymentFeatures(visible, cutoff),
    segmento: STATUS_SEGMENT.test(segmento) ? "desconhecido" : segmento,
    uf: customer.uf,
    regraMaisDe60Dias: Number(recency > BASELINE_DAYS),
    rotulo: Number(
      !next || next.issue > addCalendarDays(last.issue, churnDays),
    ),
  };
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
        const threshold = addCalendarDays(issue, CHURN_DAYS);
        const next = observed[index + 1];
        return (
          threshold >= PRD_REFERENCE_START &&
          threshold <= PRD_END &&
          (!next || next.issue > threshold)
        );
      })
    ) {
      clientesNoPeriodo += 1;
    }
    const last = observed.at(-1);
    if (last && daysBetween(last.issue, PRD_END) >= CHURN_DAYS) {
      clientesEm30Setembro += 1;
    }
  }
  return { clientesNoPeriodo, clientesEm30Setembro };
}

export function buildChurnDataset(input: ChurnDatasetInput) {
  const histories = customerHistories(input);
  const customers = input.clientes.toSorted((left, right) =>
    left.id.localeCompare(right.id),
  );
  const linhas: ChurnDatasetRow[] = [];
  const porCorte = monthlyCutoffs(
    input.coberturaInicio,
    input.coberturaFim,
  ).map((dataCorte) => {
    const before = linhas.length;
    let positivos = 0;
    for (const customer of customers) {
      const history = histories.get(customer.id);
      if (!history) continue;
      const row = snapshot(customer, history, dataCorte, input.coberturaFim);
      if (row) {
        linhas.push(row);
        positivos += row.rotulo;
      }
    }
    return { dataCorte, linhas: linhas.length - before, positivos };
  });

  return {
    linhas,
    porCorte,
    conferenciaPrd: reconcilePrd(
      histories,
      input.coberturaInicio,
      input.coberturaFim,
    ),
  };
}
