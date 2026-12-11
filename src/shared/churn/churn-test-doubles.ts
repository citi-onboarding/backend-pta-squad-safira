import type { ChurnModel } from "./score.js";

export function syntheticModel(
  weights: Partial<Record<ChurnModel["encodedColumns"][number], number>> = {},
): ChurnModel {
  const means = {
    diasDesdeUltimaCompra: 0,
    compras90Dias: 0,
    compras180Dias: 0,
    compras365Dias: 0,
    variacaoFaturamentoPct: 0,
    ticketMedioCentavos: 0,
    intervaloMedioDias: 0,
    percentualTitulosPagosComAtraso: 0,
    diasMediosAtraso: 0,
    valorVencidoCentavos: 0,
  };
  const numericColumns = Object.keys(means) as (keyof ChurnModel["means"])[];
  const categories = {
    segmento: ["Synthetic retail", "desconhecido"],
    uf: ["PE", "desconhecido"],
  };
  const encodedColumns: ChurnModel["encodedColumns"] = [
    ...numericColumns,
    "segmento=Synthetic retail",
    "segmento=desconhecido",
    "uf=PE",
    "uf=desconhecido",
  ];
  return {
    version: "synthetic-model",
    trainedAt: "2026-12-01",
    inputColumns: [...numericColumns, "segmento", "uf"],
    encodedColumns,
    means,
    scales: Object.fromEntries(
      numericColumns.map((column) => [column, 1]),
    ) as ChurnModel["scales"],
    categories,
    coefficients: encodedColumns.map((column) => weights[column] ?? 0),
    intercept: 0,
    thresholds: { medium: 0.35, high: 0.75 },
  };
}
