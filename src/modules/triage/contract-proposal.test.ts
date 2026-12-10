import { describe, expect, it } from "vitest";

import { buildContractProposal } from "./contract-proposal.js";
import type { PropostaContrato } from "./triage.schemas.js";

// IA-04: the contract proposal for review. Every date and the payment term in
// days come from code (RN-11, RN-19); the alerts from current data.

const TODAY = "2026-12-09";

const customer = {
  id: "20000000-0000-4000-8000-000000000032",
  codigoErp: "C0032",
  razaoSocial: "Construtora Maracatu Ltda",
};

function proposta(overrides: Partial<PropostaContrato> = {}): PropostaContrato {
  return {
    numero: "CF-2025-014",
    cliente: "C0032",
    nome_cliente_no_documento: "Construtora Maracatu",
    cnpj_no_documento: null,
    inicio: "2026-01-15",
    fim: "2027-01-14",
    vigencia_meses: null,
    data_base_vigencia: null,
    aviso_previo_dias: 30,
    renovacao_automatica: false,
    prazo_pagamento: "30 dias",
    volume_minimo_mensal_centavos: 4_000_000,
    tem_aditivo: false,
    trechos: {
      fim: "vigência até 14/01/2027",
      aviso_previo: "aviso prévio de 30 dias",
      renovacao: null,
      prazo_pagamento: "pagamento em 30 dias",
      volume_minimo: "volume mínimo mensal de R$ 40.000,00",
    },
    alertas: [],
    ...overrides,
  };
}

function build(
  overrides: Partial<PropostaContrato> = {},
  context: Partial<{
    cliente: typeof customer | null;
    numeroJaCadastrado: boolean;
    today: string;
  }> = {},
) {
  return buildContractProposal({
    proposta: proposta(overrides),
    cliente: customer,
    numeroJaCadastrado: false,
    today: TODAY,
    ...context,
  });
}

describe("buildContractProposal", () => {
  it("keeps a printed end and computes the notice deadline", () => {
    expect(build()).toEqual({
      numero: "CF-2025-014",
      cliente: customer,
      inicio: "2026-01-15",
      fim: "2027-01-14",
      fimCalculadoPelaVigencia: false,
      avisoPrevioDias: 30,
      renovacaoAutomatica: false,
      prazoPagamentoDias: 30,
      prazoPagamentoNoDocumento: "30 dias",
      volumeMinimoCentavos: 4_000_000,
      temAditivo: false,
      antecedenciaAvisoDias: 30,
      dataLimiteAviso: "2026-12-15",
      trechos: {
        fim: "vigência até 14/01/2027",
        avisoPrevio: "aviso prévio de 30 dias",
        renovacao: null,
        prazoPagamento: "pagamento em 30 dias",
        volumeMinimo: "volume mínimo mensal de R$ 40.000,00",
      },
      alertas: [],
    });
  });

  it("computes the end of a term stated in months (US-020, criterion 2)", () => {
    const contrato = build({
      fim: null,
      vigencia_meses: 12,
      data_base_vigencia: "2026-01-15",
      aviso_previo_dias: 60,
    });

    expect(contrato.fim).toBe("2027-01-14");
    expect(contrato.fimCalculadoPelaVigencia).toBe(true);
    expect(contrato.dataLimiteAviso).toBe("2026-11-15");
  });

  it("computes the spike case whose deadline is 24/11/2026", () => {
    const contrato = build({ fim: "2026-12-24", aviso_previo_dias: 30 });

    expect(contrato.dataLimiteAviso).toBe("2026-11-24");
  });

  it("reads cash payment as 0 days", () => {
    expect(build({ prazo_pagamento: "à vista" }).prazoPagamentoDias).toBe(0);
  });

  it("leaves an installment schedule for the manager to check", () => {
    const contrato = build({ prazo_pagamento: "30/60/90" });

    expect(contrato.prazoPagamentoDias).toBeNull();
    expect(contrato.prazoPagamentoNoDocumento).toBe("30/60/90");
    expect(contrato.alertas).toEqual([
      {
        categoria: "PRAZO_DE_PAGAMENTO_A_CONFERIR",
        detalhe: 'Confira o prazo de pagamento: o contrato diz "30/60/90".',
      },
    ]);
  });

  it("keeps a missing payment term and volume null, without alerts", () => {
    const contrato = build({
      prazo_pagamento: null,
      volume_minimo_mensal_centavos: null,
    });

    expect(contrato.prazoPagamentoDias).toBeNull();
    expect(contrato.prazoPagamentoNoDocumento).toBeNull();
    expect(contrato.volumeMinimoCentavos).toBeNull();
    expect(contrato.alertas).toEqual([]);
  });

  it("passes the addendum on (US-020, criterion 4)", () => {
    expect(build({ tem_aditivo: true }).temAditivo).toBe(true);
  });

  it("warns about a number already registered", () => {
    expect(build({}, { numeroJaCadastrado: true }).alertas).toEqual([
      {
        categoria: "CONTRATO_JA_CADASTRADO",
        detalhe: "Já existe um contrato com o número CF-2025-014.",
      },
    ]);
  });

  it("warns about a term already over, by today's date in Recife", () => {
    expect(build({ fim: "2026-12-08" }).alertas).toEqual([
      {
        categoria: "CONTRATO_LIDO_JA_TERMINOU",
        detalhe: "A vigência deste contrato terminou em 08/12/2026.",
      },
    ]);
    expect(build({ fim: TODAY }).alertas).toEqual([]);
  });

  it("proposes no customer until one is selected", () => {
    expect(build({}, { cliente: null }).cliente).toBeNull();
  });

  it("always proposes a 30-day lead time (question 19)", () => {
    expect(build({ aviso_previo_dias: 90 }).antecedenciaAvisoDias).toBe(30);
  });

  it("refuses a proposal without an end or a duration", () => {
    expect(() =>
      build({ fim: null, vigencia_meses: null, data_base_vigencia: null }),
    ).toThrow(RangeError);
  });
});
