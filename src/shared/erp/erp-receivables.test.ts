import { describe, expect, it } from "vitest";

import type { ErpTitulo } from "./erp-client.schemas.js";
import { erpDay, parseParcela, toCreditReceivable } from "./erp-receivables.js";

function erpTitulo(overrides: Partial<ErpTitulo> = {}): ErpTitulo {
  return {
    numero: 90_001,
    cliente: "C0001",
    pedidoErp: 5_001,
    parcela: "1/3",
    valorCentavos: 150_000,
    emissao: "2026-11-01",
    vencimento: "2026-12-01",
    pagamento: null,
    status: "EM_ABERTO",
    atualizadoEm: "2026-11-30T10:00:00-03:00",
    ...overrides,
  };
}

describe("parseParcela", () => {
  it("reads the installment number of the ERP and spreadsheet forms", () => {
    expect(parseParcela("1/3")).toBe(1);
    expect(parseParcela("02/03")).toBe(2);
    expect(parseParcela("3 de 3")).toBe(3);
  });

  it("returns null for anything else", () => {
    expect(parseParcela("única")).toBeNull();
    expect(parseParcela("")).toBeNull();
  });
});

describe("erpDay", () => {
  it("keeps the day the ERP wrote, before any offset", () => {
    expect(erpDay("2026-03-15T22:00:00-03:00").toISOString()).toBe(
      "2026-03-15T00:00:00.000Z",
    );
    expect(erpDay("2026-03-15").toISOString()).toBe("2026-03-15T00:00:00.000Z");
  });
});

describe("toCreditReceivable", () => {
  it("turns an ERP receivable into a credit receivable with text numbers", () => {
    expect(toCreditReceivable(erpTitulo())).toEqual({
      numero: "90001",
      parcela: 1,
      valorCentavos: 150_000,
      vencimento: "2026-12-01",
      status: "EM_ABERTO",
      origem: "ERP",
    });
  });

  it("reads the due day before any offset", () => {
    expect(
      toCreditReceivable(erpTitulo({ vencimento: "2026-12-01T23:30:00-03:00" }))
        .vencimento,
    ).toBe("2026-12-01");
  });

  it("keeps a receivable whose installment cannot be read, with installment 0", () => {
    // Its amount still uses credit; only the sync needs the installment.
    expect(toCreditReceivable(erpTitulo({ parcela: "única" }))).toMatchObject({
      parcela: 0,
      valorCentavos: 150_000,
    });
  });
});
