import { describe, expect, it } from "vitest";

import { churnSnapshot } from "./churn-features.js";

const amountCentavos = 1_000;
const spreadsheetPaymentCutoff = "2026-09-15";

describe("churn overdue balance and spreadsheet payment coverage", () => {
  it.each([
    {
      name: "spreadsheet due before the limit counts",
      origem: "PLANILHA",
      vencimento: "2026-09-14",
      paymentLimit: spreadsheetPaymentCutoff,
      expectedCentavos: amountCentavos,
    },
    {
      name: "spreadsheet due on the limit counts",
      origem: "PLANILHA",
      vencimento: spreadsheetPaymentCutoff,
      paymentLimit: spreadsheetPaymentCutoff,
      expectedCentavos: amountCentavos,
    },
    {
      name: "spreadsheet due after limit is excluded",
      origem: "PLANILHA",
      vencimento: "2026-09-16",
      paymentLimit: spreadsheetPaymentCutoff,
      expectedCentavos: 0,
    },
    {
      name: "excludes spreadsheet without payments",
      origem: "PLANILHA",
      vencimento: "2026-09-14",
      paymentLimit: null,
      expectedCentavos: 0,
    },
    {
      name: "ERP due after the limit counts",
      origem: "ERP",
      vencimento: "2026-09-16",
      paymentLimit: spreadsheetPaymentCutoff,
      expectedCentavos: amountCentavos,
    },
  ] as const)(
    "$name",
    ({ origem, vencimento, paymentLimit, expectedCentavos }) => {
      const title = {
        clienteId: "synthetic-customer",
        pedidoErp: "synthetic-order",
        emissao: "2026-09-01",
        vencimento,
        pagamento: null,
        valorCentavos: amountCentavos,
        origem,
      };
      const history = {
        titles: [title],
        purchases: [{ pedidoErp: title.pedidoErp, issue: title.emissao }],
        spreadsheetPaymentCutoff: paymentLimit,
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
