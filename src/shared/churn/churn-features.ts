import { daysBetween } from "../credit/business-date.js";
import type {
  OrigemTitulo,
  StatusTitulo,
} from "../database/generated/enums.js";
import { diasSemComprarParaAlerta } from "./churn-window.js";

const YEAR_DAYS = 365;
const SPREADSHEET_SETTLEMENT_DAYS = 7;
export const UNKNOWN_CATEGORY = "desconhecido";
const STATUS_SEGMENT = /^(?:cliente\s+)?(?:inativ[oa]|bloquead[oa])$/u;

export function normalizeSegment(segment: string | null): string {
  const normalized = segment?.trim().toLowerCase() ?? "";
  return normalized === "" || STATUS_SEGMENT.test(normalized)
    ? UNKNOWN_CATEGORY
    : normalized;
}

export interface ChurnReceivable {
  clienteId: string;
  pedidoErp: string;
  emissao: string;
  vencimento: string;
  pagamento: string | null;
  valorCentavos: number;
  origem: OrigemTitulo;
  status: StatusTitulo;
}

export interface ChurnCustomer {
  id: string;
  segmento: string;
  uf: string;
}

export interface ChurnFeatures {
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
  segmento: string | null;
  uf: string | null;
}

interface Purchase {
  pedidoErp: string;
  issue: string;
}

export interface CustomerHistory {
  titles: ChurnReceivable[];
  purchases: Purchase[];
  spreadsheetPaymentCutoff: string | null;
}

export function addCalendarDays(day: string, offset: number): string {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export function effectiveSpreadsheetPaymentCutoff(
  latestPayment: string | null,
  cutoff: string,
): string | null {
  if (latestPayment === null) return null;
  const limit = addCalendarDays(latestPayment, -SPREADSHEET_SETTLEMENT_DAYS);
  return limit < cutoff ? limit : cutoff;
}

function windowStart(cutoff: string, days: number): string {
  return addCalendarDays(cutoff, 1 - days);
}

export function monthStart(day: string, offset: number): string {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 10);
}

export function customerHistories(
  titles: readonly ChurnReceivable[],
  spreadsheetPaymentCutoff: string | null,
): Map<string, CustomerHistory> {
  const histories = new Map<string, CustomerHistory>();
  const grouped = new Map<string, ChurnReceivable[]>();
  for (const title of titles) {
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
    histories.set(id, { titles, purchases, spreadsheetPaymentCutoff });
  }
  return histories;
}

function purchaseFeatures(
  visible: readonly ChurnReceivable[],
  purchases: readonly Purchase[],
  cutoff: string,
) {
  const first90 = windowStart(cutoff, 90);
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

function paymentFeatures(
  visible: readonly ChurnReceivable[],
  cutoff: string,
  spreadsheetPaymentCutoff: string | null,
) {
  const firstYear = windowStart(cutoff, YEAR_DAYS);
  let paid = 0;
  let late = 0;
  let lateDays = 0;
  let overdueCentavos = 0;

  for (const title of visible) {
    const payment = title.pagamento;
    if (payment === null && title.status === "PAGO") continue;
    if (payment === null || payment > cutoff) {
      if (
        title.vencimento < cutoff &&
        (title.origem === "ERP" ||
          (spreadsheetPaymentCutoff !== null &&
            title.vencimento <= spreadsheetPaymentCutoff))
      ) {
        overdueCentavos += title.valorCentavos;
      }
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

export function churnSnapshot(
  customer: ChurnCustomer,
  history: CustomerHistory | undefined,
  cutoff: string,
) {
  const index =
    history?.purchases.findLastIndex(({ issue }) => issue <= cutoff) ?? -1;
  const last = history?.purchases[index];
  if (!history || !last) return { kind: "no-purchase" } as const;

  const recency = daysBetween(last.issue, cutoff);
  const lossDays = diasSemComprarParaAlerta(customer.segmento);
  if (recency >= lossDays) return { kind: "inactive", recency } as const;

  const visible = history.titles.filter(({ emissao }) => emissao <= cutoff);
  const features = {
    diasDesdeUltimaCompra: recency,
    ...purchaseFeatures(visible, history.purchases.slice(0, index + 1), cutoff),
    ...paymentFeatures(
      visible,
      cutoff,
      effectiveSpreadsheetPaymentCutoff(
        history.spreadsheetPaymentCutoff,
        cutoff,
      ),
    ),
    segmento: normalizeSegment(customer.segmento),
    uf: customer.uf,
  };

  return {
    kind: "modeled",
    features,
    lossDays,
    lastPurchase: last.issue,
    nextPurchase: history.purchases[index + 1]?.issue,
  } as const;
}

export function escapeCsvFormula(value: string): string {
  return /^\s*[=+@-]/u.test(value) ? "'" + value : value;
}

export function revenueChangeDecimal(value: number): string {
  return value.toFixed(2);
}
