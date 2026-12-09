import { formatarReais } from "../money.js";
import {
  type ChurnFeatures,
  escapeCsvFormula,
  normalizeSegment,
  revenueChangeDecimal,
  UNKNOWN_CATEGORY,
} from "./churn-features.js";
import modelParameters from "./churn-model.json" with { type: "json" };

type CategoricalColumn = "segmento" | "uf";
type NumericColumn = Exclude<keyof ChurnFeatures, CategoricalColumn>;
type EncodedColumn = NumericColumn | `${CategoricalColumn}=${string}`;

export interface ChurnModel {
  version: string;
  trainedAt: string;
  inputColumns: (keyof ChurnFeatures)[];
  encodedColumns: EncodedColumn[];
  means: Record<NumericColumn, number>;
  scales: Record<NumericColumn, number>;
  categories: Record<CategoricalColumn, string[]>;
  coefficients: number[];
  intercept: number;
  thresholds: { medium: number; high: number };
}

export interface ChurnScore {
  probabilidade: number;
  faixa: "BAIXO" | "MEDIO" | "ALTO";
  motivoPrincipal: string;
}

export const churnModel = modelParameters as ChurnModel;

const GENERIC_REASON =
  "Risco calculado pelo histórico de compras e pagamentos.";
const numberFormatter = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 2,
});

const reasonFormatters: Partial<
  Record<NumericColumn, (features: ChurnFeatures) => string | undefined>
> = {
  diasDesdeUltimaCompra: ({ diasDesdeUltimaCompra }) =>
    `Está há ${numberFormatter.format(diasDesdeUltimaCompra)} dias sem comprar.`,
  variacaoFaturamentoPct: ({ variacaoFaturamentoPct }) => {
    if (variacaoFaturamentoPct === null || variacaoFaturamentoPct >= 0) return;
    return `Comprou ${numberFormatter.format(-variacaoFaturamentoPct)}% menos nos últimos 3 meses.`;
  },
  compras90Dias: ({ compras90Dias }) =>
    `Fez ${numberFormatter.format(compras90Dias)} pedido(s) nos últimos 90 dias.`,
  intervaloMedioDias: ({ intervaloMedioDias, diasDesdeUltimaCompra }) => {
    if (
      intervaloMedioDias === null ||
      diasDesdeUltimaCompra <= intervaloMedioDias
    )
      return;
    return `Costuma comprar a cada ${numberFormatter.format(intervaloMedioDias)} dias, e já passou disso.`;
  },
  valorVencidoCentavos: ({ valorVencidoCentavos }) => {
    if (valorVencidoCentavos <= 0) return;
    return `Tem ${formatarReais(valorVencidoCentavos)} em títulos vencidos.`;
  },
  percentualTitulosPagosComAtraso: ({ percentualTitulosPagosComAtraso }) => {
    if (
      percentualTitulosPagosComAtraso === null ||
      percentualTitulosPagosComAtraso <= 0
    )
      return;
    return `Pagou ${numberFormatter.format(percentualTitulosPagosComAtraso)}% dos títulos com atraso no último ano.`;
  },
};

function isNumericColumn(column: EncodedColumn): column is NumericColumn {
  return !column.includes("=");
}

function modelCategory(
  column: CategoricalColumn,
  value: string | null,
  choices: readonly string[],
): string {
  if (column === "segmento") {
    const csvValue = escapeCsvFormula(normalizeSegment(value));
    return (
      choices.find((choice) => normalizeSegment(choice) === csvValue) ??
      UNKNOWN_CATEGORY
    );
  }
  if (value === null || value.trim() === "") return UNKNOWN_CATEGORY;
  const csvValue = escapeCsvFormula(value);
  return choices.includes(csvValue) ? csvValue : UNKNOWN_CATEGORY;
}

function standardizedValue(
  features: ChurnFeatures,
  model: ChurnModel,
  column: NumericColumn,
): number {
  const observed = features[column];
  if (observed === null) return 0;
  const value =
    column === "variacaoFaturamentoPct"
      ? Number(revenueChangeDecimal(observed))
      : observed;
  return (value - model.means[column]) / model.scales[column];
}

function pickReason(
  features: ChurnFeatures,
  contributions: { column: EncodedColumn; contribution: number }[],
): string {
  const ranked = contributions
    .filter(({ contribution }) => contribution > 0)
    .sort((left, right) => right.contribution - left.contribution);

  for (const { column } of ranked) {
    const render = isNumericColumn(column)
      ? reasonFormatters[column]
      : undefined;
    if (!render) return GENERIC_REASON;
    const reason = render(features);
    if (reason !== undefined) return reason;
  }
  return GENERIC_REASON;
}

function sigmoid(logit: number): number {
  if (logit >= 0) return 1 / (1 + Math.exp(-logit));
  const exp = Math.exp(logit);
  return exp / (1 + exp);
}

function riskBand(
  probability: number,
  thresholds: ChurnModel["thresholds"],
): ChurnScore["faixa"] {
  if (probability >= thresholds.high) return "ALTO";
  if (probability >= thresholds.medium) return "MEDIO";
  return "BAIXO";
}

export function scoreChurn(
  features: ChurnFeatures,
  model: ChurnModel,
): ChurnScore {
  const segment = `segmento=${modelCategory("segmento", features.segmento, model.categories.segmento)}`;
  const state = `uf=${modelCategory("uf", features.uf, model.categories.uf)}`;
  const contributions = model.encodedColumns.map((column, index) => {
    const coefficient = model.coefficients[index];
    if (coefficient === undefined)
      throw new Error("Churn model is missing a coefficient.");
    const value = isNumericColumn(column)
      ? standardizedValue(features, model, column)
      : Number(column === segment || column === state);
    return { column, contribution: coefficient * value };
  });
  const logit =
    model.intercept +
    contributions.reduce((sum, entry) => sum + entry.contribution, 0);
  const probabilidade = sigmoid(logit);
  return {
    probabilidade,
    faixa: riskBand(probabilidade, model.thresholds),
    motivoPrincipal: pickReason(features, contributions),
  };
}
