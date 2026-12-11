import { describe, expect, it } from "vitest";

import { normalizarPrazoPagamento } from "./payment-term.js";

// IA-04: the model returns the payment term as printed; code turns it into
// days, or leaves it for the manager to check (spike finding).
describe("normalizarPrazoPagamento", () => {
  it.each([
    ["30 dias", 30],
    ["30 DIAS", 30],
    ["pagamento em 28 dias da emissão da nota", 28],
    ["45 DDL", 45],
    [" 60 dias ", 60],
    ["30 (trinta) dias", 30],
    ["45 dd", 45],
  ])("reads %j as %d days", (texto, dias) => {
    expect(normalizarPrazoPagamento(texto)).toEqual({ dias, aConferir: false });
  });

  it.each(["à vista", "A VISTA", "Pagamento à vista", "a vista"])(
    "reads %j as cash, 0 days",
    (texto) => {
      expect(normalizarPrazoPagamento(texto)).toEqual({
        dias: 0,
        aConferir: false,
      });
    },
  );

  it.each([
    "30/60/90",
    "30/60/90 dias",
    "30 e 60 dias",
    "conforme negociação",
    "à vista ou 30 dias",
    "2147483648 dias",
    "",
    // A count of installments or a day of the month is not a number of days.
    "Pagamento em 3 parcelas mensais",
    "Vencimento todo dia 10",
    "dia 10 do mês seguinte",
    "30",
    // Business days are not calendar days.
    "30 dias úteis",
    "30 dias uteis",
  ])("leaves %j for the manager to check", (texto) => {
    expect(normalizarPrazoPagamento(texto)).toEqual({
      dias: null,
      aConferir: true,
    });
  });

  it("has nothing to check when the contract states no term", () => {
    expect(normalizarPrazoPagamento(null)).toEqual({
      dias: null,
      aConferir: false,
    });
  });
});
