import { readFile } from "node:fs/promises";

import { assert, describe, expect, it } from "vitest";

import {
  type ChurnFeatures,
  type ChurnModel,
  type RiskBand,
  loadChurnScore,
  syntheticModel,
} from "../../../tests/churn-fixtures.js";

const pythonExamples: {
  name: string;
  features: ChurnFeatures;
  expected: { probabilidade: number; faixa: RiskBand } | null;
}[] = [
  {
    name: "observed zero revenue change and familiar categories",
    features: {
      diasDesdeUltimaCompra: 18,
      compras90Dias: 3,
      compras180Dias: 6,
      compras365Dias: 12,
      variacaoFaturamentoPct: 0,
      ticketMedioCentavos: 11_000,
      intervaloMedioDias: 24.5,
      percentualTitulosPagosComAtraso: 0,
      diasMediosAtraso: null,
      valorVencidoCentavos: 0,
      segmento: "Revenda",
      uf: "PE",
    },
    expected: null,
  },
  {
    name: "missing numeric values and an empty segment",
    features: {
      diasDesdeUltimaCompra: 65,
      compras90Dias: 1,
      compras180Dias: 1,
      compras365Dias: 1,
      variacaoFaturamentoPct: null,
      ticketMedioCentavos: 8_200,
      intervaloMedioDias: null,
      percentualTitulosPagosComAtraso: null,
      diasMediosAtraso: null,
      valorVencidoCentavos: 8_200,
      segmento: "",
      uf: null,
    },
    expected: null,
  },
  {
    name: "two-decimal CSV parity and unseen categories",
    features: {
      diasDesdeUltimaCompra: 49,
      compras90Dias: 2,
      compras180Dias: 5,
      compras365Dias: 9,
      variacaoFaturamentoPct: -33.336,
      ticketMedioCentavos: 25_500,
      intervaloMedioDias: 31.25,
      percentualTitulosPagosComAtraso: 37.5,
      diasMediosAtraso: 6.5,
      valorVencidoCentavos: 30_900,
      segmento: "Unseen synthetic segment",
      uf: "ZZ",
    },
    expected: null,
  },
];

describe("churn score parity with Python", () => {
  it.each(pythonExamples)("matches Python for $name", async (example) => {
    const { scoreChurn } = await loadChurnScore();
    // Green: fill the three probabilities and bands from train.py using
    // these synthetic inputs and the exported model. Python reads -33.34
    // from the DATA-05 CSV for the third row's revenue variation.
    assert(
      example.expected,
      "Fill the Python probability and band after training in Green",
    );
    const model = JSON.parse(
      await readFile(new URL("./churn-model.json", import.meta.url), "utf8"),
    ) as ChurnModel;

    const score = scoreChurn(example.features, model);

    expect(score.probabilidade).toBeCloseTo(example.expected.probabilidade, 9);
    expect(score.faixa).toBe(example.expected.faixa);
  });
});

const observedFeatures: ChurnFeatures = {
  diasDesdeUltimaCompra: 75,
  compras90Dias: 2,
  compras180Dias: 5,
  compras365Dias: 9,
  variacaoFaturamentoPct: -25,
  ticketMedioCentavos: 52_500,
  intervaloMedioDias: 30,
  percentualTitulosPagosComAtraso: 40,
  diasMediosAtraso: 8,
  valorVencidoCentavos: 125_000,
  segmento: "Synthetic retail",
  uf: "PE",
};

describe("modeled churn reasons", () => {
  it.each([
    ["diasDesdeUltimaCompra", 1, "Está há 75 dias sem comprar."],
    ["variacaoFaturamentoPct", -1, "Comprou 25% menos nos últimos 3 meses."],
    ["compras90Dias", 1, "Fez 2 pedido(s) nos últimos 90 dias."],
    [
      "intervaloMedioDias",
      1,
      "Costuma comprar a cada 30 dias, e já passou disso.",
    ],
    ["valorVencidoCentavos", 1, "Tem R$ 1.250,00 em títulos vencidos."],
    [
      "percentualTitulosPagosComAtraso",
      1,
      "Pagou 40% dos títulos com atraso no último ano.",
    ],
  ] as const)("renders the %s reason", async (feature, coefficient, reason) => {
    const { scoreChurn } = await loadChurnScore();
    const model = syntheticModel({ [feature]: coefficient });

    const score = scoreChurn(observedFeatures, model);

    expect(score.motivoPrincipal.replace(/\u00a0/g, " ")).toBe(reason);
  });

  it("ranks reasons by the standardized contribution", async () => {
    const { scoreChurn } = await loadChurnScore();
    const model = syntheticModel({
      diasDesdeUltimaCompra: 3,
      compras90Dias: 1,
    });
    model.means.diasDesdeUltimaCompra = 74;
    model.scales.diasDesdeUltimaCompra = 3;

    const score = scoreChurn(observedFeatures, model);

    expect(score.motivoPrincipal).toBe("Fez 2 pedido(s) nos últimos 90 dias.");
  });

  it("skips a lower-revenue reason when revenue increased", async () => {
    const { scoreChurn } = await loadChurnScore();
    const model = syntheticModel({
      variacaoFaturamentoPct: 5,
      diasDesdeUltimaCompra: 1,
    });

    const score = scoreChurn(
      { ...observedFeatures, variacaoFaturamentoPct: 25 },
      model,
    );

    expect(score.motivoPrincipal).toBe("Está há 75 dias sem comprar.");
  });

  it("skips the interval reason when the typical interval has not elapsed", async () => {
    const { scoreChurn } = await loadChurnScore();
    const model = syntheticModel({ intervaloMedioDias: 5, compras90Dias: 1 });

    const score = scoreChurn(
      { ...observedFeatures, diasDesdeUltimaCompra: 30 },
      model,
    );

    expect(score.motivoPrincipal).toBe("Fez 2 pedido(s) nos últimos 90 dias.");
  });

  it.each([
    [
      "an unmapped leading contribution",
      syntheticModel({ diasMediosAtraso: 1 }),
    ],
    ["no positive contribution", syntheticModel()],
  ] as const)("uses the generic reason for %s", async (_case, model) => {
    const { scoreChurn } = await loadChurnScore();

    const score = scoreChurn(observedFeatures, model);

    expect(score.motivoPrincipal).toBe(
      "Risco calculado pelo histórico de compras e pagamentos.",
    );
  });
});
