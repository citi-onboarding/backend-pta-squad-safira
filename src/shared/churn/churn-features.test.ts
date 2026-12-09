import { describe, expect, it } from "vitest";

import { addDays } from "../credit/business-date.js";
import { churnSnapshot, customerHistories } from "./churn-features.js";
import { diasSemComprarParaAlerta } from "./churn-window.js";

const amountCentavos = 1_000;
const latestSpreadsheetPayment = "2026-09-22";

describe("churn model population", () => {
  it.each([
    { segment: "Construtora Civil", recency: 120, kind: "modeled" },
    {
      segment: "Varejo",
      recency: diasSemComprarParaAlerta("Varejo"),
      kind: "inactive",
    },
  ])(
    "classifies $segment at $recency days as $kind",
    ({ segment, recency, kind }) => {
      const cutoff = "2026-10-01";
      const issue = addDays(cutoff, -recency);
      const customer = {
        id: "synthetic-customer",
        segmento: segment,
        uf: "PE",
      };
      const title = {
        clienteId: customer.id,
        pedidoErp: "synthetic-order",
        emissao: issue,
        vencimento: issue,
        pagamento: issue,
        valorCentavos: amountCentavos,
        origem: "ERP" as const,
        status: "PAGO" as const,
      };
      const history = customerHistories([title], null).get(customer.id);

      const snapshot = churnSnapshot(customer, history, cutoff);

      expect(snapshot.kind).toBe(kind);
      if (snapshot.kind === "modeled") {
        expect(snapshot.lossDays).toBe(diasSemComprarParaAlerta(segment));
      }
    },
  );
});

it("excludes an undated paid receivable from overdue and delay features", () => {
  const customer = { id: "synthetic-customer", segmento: "Varejo", uf: "PE" };
  const title = {
    clienteId: customer.id,
    emissao: "2026-09-01",
    vencimento: "2026-09-10",
    valorCentavos: amountCentavos,
    origem: "ERP" as const,
    status: "PAGO" as const,
  };
  const datedTitles = [
    { ...title, pedidoErp: "on-time", pagamento: title.vencimento },
    { ...title, pedidoErp: "late", pagamento: "2026-09-15" },
  ];
  const titles = [
    ...datedTitles,
    { ...title, pedidoErp: "undated", pagamento: null },
  ];
  const history = customerHistories(titles, null).get(customer.id);

  expect(churnSnapshot(customer, history, "2026-10-01")).toMatchObject({
    kind: "modeled",
    features: {
      valorVencidoCentavos: 0,
      percentualTitulosPagosComAtraso: 50,
      diasMediosAtraso: 5,
    },
  });
});

describe("churn overdue balance and spreadsheet payment coverage", () => {
  it.each([
    {
      name: "spreadsheet due before the limit counts",
      origem: "PLANILHA",
      vencimento: "2026-09-14",
      latestPayment: latestSpreadsheetPayment,
      expectedCentavos: amountCentavos,
    },
    {
      name: "spreadsheet due exactly seven days before the latest payment counts",
      origem: "PLANILHA",
      vencimento: "2026-09-15",
      latestPayment: latestSpreadsheetPayment,
      expectedCentavos: amountCentavos,
    },
    {
      name: "spreadsheet due within the seven-day settlement allowance is excluded",
      origem: "PLANILHA",
      vencimento: "2026-09-16",
      latestPayment: latestSpreadsheetPayment,
      expectedCentavos: 0,
    },
    {
      name: "excludes spreadsheet without payments",
      origem: "PLANILHA",
      vencimento: "2026-09-14",
      latestPayment: null,
      expectedCentavos: 0,
    },
    {
      name: "ERP due after the limit counts",
      origem: "ERP",
      vencimento: "2026-09-16",
      latestPayment: latestSpreadsheetPayment,
      expectedCentavos: amountCentavos,
    },
  ] as const)(
    "$name",
    ({ origem, vencimento, latestPayment, expectedCentavos }) => {
      const title = {
        clienteId: "synthetic-customer",
        pedidoErp: "synthetic-order",
        emissao: "2026-09-01",
        vencimento,
        pagamento: null,
        valorCentavos: amountCentavos,
        origem,
        status: "EM_ABERTO" as const,
      };
      const history = {
        titles: [title],
        purchases: [{ pedidoErp: title.pedidoErp, issue: title.emissao }],
        spreadsheetPaymentCutoff: latestPayment,
      };

      const snapshot = churnSnapshot(
        { id: title.clienteId, segmento: "Synthetic", uf: "PE" },
        history,
        "2026-10-01",
      );

      expect(snapshot).toMatchObject({
        kind: "modeled",
        features: { valorVencidoCentavos: expectedCentavos },
      });
    },
  );
});
