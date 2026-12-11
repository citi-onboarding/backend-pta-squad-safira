import { assert, describe, expect, it } from "vitest";

import {
  type ChurnFeatures,
  churnSnapshot,
  customerHistories,
} from "./churn-features.js";
import { syntheticModel } from "./churn-test-doubles.js";
import { diasSemComprarParaAlerta } from "./churn-window.js";
import { type ChurnScore, churnModel, scoreChurn } from "./score.js";

const pythonExamples: {
  name: string;
  features: ChurnFeatures;
  expected: Pick<ChurnScore, "probabilidade" | "faixa">;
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
    expected: { probabilidade: 0.14699428932406913, faixa: "BAIXO" },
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
    expected: { probabilidade: 0.9896214395811644, faixa: "ALTO" },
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
    // The Python reference uses the DATA-05 CSV value of -33.34.
    expected: { probabilidade: 0.949732822178238, faixa: "ALTO" },
  },
];

describe("churn score parity with Python", () => {
  it.each(pythonExamples)("matches Python for $name", (example) => {
    const score = scoreChurn(example.features, churnModel);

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

it.each(["CONSTRUTORA", " construtora ", "Construtora"])(
  "uses the construction category and loss window for %j",
  (segmento) => {
    const customer = {
      id: "synthetic-construction",
      segmento: "Construtora",
      uf: "PE",
    };
    const title = {
      clienteId: customer.id,
      pedidoErp: "synthetic-order",
      emissao: "2026-08-01",
      vencimento: "2026-08-01",
      pagamento: "2026-08-01",
      valorCentavos: 1_000,
      origem: "ERP" as const,
      status: "PAGO" as const,
    };
    const history = customerHistories([title], null).get(customer.id);
    const snapshot = churnSnapshot(customer, history, "2026-08-31");
    assert(snapshot.kind === "modeled");
    const category = snapshot.features.segmento;
    assert(category !== null);

    const model = syntheticModel();
    model.categories.segmento = [category, "desconhecido"];
    model.encodedColumns = [`segmento=${category}`, "segmento=desconhecido"];
    model.coefficients = [2, -2];

    expect(diasSemComprarParaAlerta(segmento)).toBe(
      diasSemComprarParaAlerta("construtora"),
    );
    expect(
      scoreChurn({ ...observedFeatures, segmento }, model).probabilidade,
    ).toBeCloseTo(1 / (1 + Math.exp(-2)), 9);
  },
);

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
  ] as const)("renders the %s reason", (feature, coefficient, reason) => {
    const model = syntheticModel({ [feature]: coefficient });

    const score = scoreChurn(observedFeatures, model);

    expect(score.motivoPrincipal.replace(/\u00a0/g, " ")).toBe(reason);
  });

  it("ranks reasons by the standardized contribution", () => {
    const model = syntheticModel({
      diasDesdeUltimaCompra: 3,
      compras90Dias: 1,
    });
    model.means.diasDesdeUltimaCompra = 74;
    model.scales.diasDesdeUltimaCompra = 3;

    const score = scoreChurn(observedFeatures, model);

    expect(score.motivoPrincipal).toBe("Fez 2 pedido(s) nos últimos 90 dias.");
  });

  it("skips a lower-revenue reason when revenue increased", () => {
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

  it("skips the interval reason when the typical interval has not elapsed", () => {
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
  ] as const)("uses the generic reason for %s", (_case, model) => {
    const score = scoreChurn(observedFeatures, model);

    expect(score.motivoPrincipal).toBe(
      "Risco calculado pelo histórico de compras e pagamentos.",
    );
  });
});
