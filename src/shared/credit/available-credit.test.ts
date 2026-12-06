import { describe, expect, it } from "vitest";

import type {
  CreditReceivable,
  UnbilledOrderCandidate,
} from "./available-credit.js";
import {
  calcularLimiteDisponivel,
  listOverdueReceivables,
  listSentErpOrderNumbers,
  somarPedidosNaoFaturados,
} from "./available-credit.js";

const today = "2026-11-27";

function receivable(overrides: Partial<CreditReceivable>): CreditReceivable {
  return {
    numero: "NF-1001",
    parcela: 1,
    valorCentavos: 100_000,
    vencimento: "2026-12-10",
    status: "EM_ABERTO",
    origem: "ERP",
    ...overrides,
  };
}

describe("calcularLimiteDisponivel (RN-01)", () => {
  it("keeps the whole limit for a client without receivables", () => {
    expect(
      calcularLimiteDisponivel({
        limiteCreditoCentavos: 2_000_000,
        titulos: [],
        pedidosNaoFaturadosCentavos: 0,
        hoje: today,
      }),
    ).toEqual({
      limiteCreditoCentavos: 2_000_000,
      emAbertoCentavos: 0,
      vencidoCentavos: 0,
      pedidosNaoFaturadosCentavos: 0,
      limiteDisponivelCentavos: 2_000_000,
    });
  });

  it("subtracts open and overdue receivables", () => {
    expect(
      calcularLimiteDisponivel({
        limiteCreditoCentavos: 2_000_000,
        titulos: [
          receivable({ valorCentavos: 500_000, vencimento: "2026-11-28" }),
          receivable({
            valorCentavos: 300_000,
            vencimento: "2026-11-26",
            status: "VENCIDO",
          }),
        ],
        pedidosNaoFaturadosCentavos: 0,
        hoje: today,
      }),
    ).toEqual({
      limiteCreditoCentavos: 2_000_000,
      emAbertoCentavos: 500_000,
      vencidoCentavos: 300_000,
      pedidosNaoFaturadosCentavos: 0,
      limiteDisponivelCentavos: 1_200_000,
    });
  });

  it("ignores paid receivables", () => {
    const position = calcularLimiteDisponivel({
      limiteCreditoCentavos: 2_000_000,
      titulos: [receivable({ valorCentavos: 500_000, status: "PAGO" })],
      pedidosNaoFaturadosCentavos: 0,
      hoje: today,
    });

    expect(position.limiteDisponivelCentavos).toBe(2_000_000);
  });

  it("ignores receivables loaded from the old spreadsheet", () => {
    const position = calcularLimiteDisponivel({
      limiteCreditoCentavos: 2_000_000,
      titulos: [
        receivable({ valorCentavos: 400_000, origem: "PLANILHA" }),
        receivable({
          valorCentavos: 400_000,
          origem: "PLANILHA",
          vencimento: "2026-01-10",
        }),
      ],
      pedidosNaoFaturadosCentavos: 0,
      hoje: today,
    });

    expect(position).toMatchObject({
      emAbertoCentavos: 0,
      vencidoCentavos: 0,
      pedidosNaoFaturadosCentavos: 0,
      limiteDisponivelCentavos: 2_000_000,
    });
  });

  it("returns a negative available credit when unpaid receivables pass the limit", () => {
    const position = calcularLimiteDisponivel({
      limiteCreditoCentavos: 1_000_000,
      titulos: [
        receivable({ valorCentavos: 950_000 }),
        receivable({ valorCentavos: 300_000, vencimento: "2026-11-17" }),
      ],
      pedidosNaoFaturadosCentavos: 0,
      hoje: today,
    });

    expect(position.limiteDisponivelCentavos).toBe(-250_000);
  });

  it("counts a receivable due today as open, not overdue", () => {
    const position = calcularLimiteDisponivel({
      limiteCreditoCentavos: 1_000_000,
      titulos: [receivable({ valorCentavos: 200_000, vencimento: today })],
      pedidosNaoFaturadosCentavos: 0,
      hoje: today,
    });

    expect(position).toMatchObject({
      emAbertoCentavos: 200_000,
      vencidoCentavos: 0,
    });
  });

  it("uses the due date, not the ERP status, to tell open from overdue", () => {
    const position = calcularLimiteDisponivel({
      limiteCreditoCentavos: 1_000_000,
      titulos: [
        receivable({
          valorCentavos: 100_000,
          vencimento: "2026-11-26",
          status: "EM_ABERTO",
        }),
      ],
      pedidosNaoFaturadosCentavos: 0,
      hoje: today,
    });

    expect(position).toMatchObject({
      emAbertoCentavos: 0,
      vencidoCentavos: 100_000,
    });
  });
});

describe("calcularLimiteDisponivel with unbilled orders (BACK-07)", () => {
  it("deducts the unbilled orders from the available credit", () => {
    expect(
      calcularLimiteDisponivel({
        limiteCreditoCentavos: 1_000_000,
        titulos: [receivable({ valorCentavos: 300_000 })],
        pedidosNaoFaturadosCentavos: 200_000,
        hoje: today,
      }),
    ).toEqual({
      limiteCreditoCentavos: 1_000_000,
      emAbertoCentavos: 300_000,
      vencidoCentavos: 0,
      pedidosNaoFaturadosCentavos: 200_000,
      limiteDisponivelCentavos: 500_000,
    });
  });

  it("keeps the available credit when there are no unbilled orders", () => {
    const position = calcularLimiteDisponivel({
      limiteCreditoCentavos: 1_000_000,
      titulos: [receivable({ valorCentavos: 300_000 })],
      pedidosNaoFaturadosCentavos: 0,
      hoje: today,
    });

    expect(position.pedidosNaoFaturadosCentavos).toBe(0);
    expect(position.limiteDisponivelCentavos).toBe(700_000);
  });
});

function order(
  overrides: Partial<UnbilledOrderCandidate>,
): UnbilledOrderCandidate {
  return {
    id: "pedido-1",
    status: "ENVIADO_AO_ERP",
    numeroErp: "5001",
    totalCentavos: 300_000,
    ...overrides,
  };
}

describe("somarPedidosNaoFaturados", () => {
  it("adds an order sent to the ERP that no receivable mentions", () => {
    expect(
      somarPedidosNaoFaturados({
        pedidos: [order({})],
        pedidosFaturados: [],
      }),
    ).toBe(300_000);
  });

  it("skips an order already invoiced, whatever the receivable's status", () => {
    // The receivable's own amount is counted as a receivable, never twice.
    expect(
      somarPedidosNaoFaturados({
        pedidos: [order({})],
        pedidosFaturados: ["5001"],
      }),
    ).toBe(0);
  });

  it("adds an order being sent, which has no ERP number yet", () => {
    expect(
      somarPedidosNaoFaturados({
        pedidos: [
          order({ id: "pedido-2", status: "ENVIANDO", numeroErp: null }),
        ],
        pedidosFaturados: [],
      }),
    ).toBe(300_000);
  });

  it("skips the order being checked", () => {
    expect(
      somarPedidosNaoFaturados({
        pedidos: [
          order({ id: "pedido-1" }),
          order({
            id: "pedido-2",
            status: "ENVIANDO",
            numeroErp: null,
            totalCentavos: 100_000,
          }),
        ],
        pedidosFaturados: [],
        ignorarPedidoId: "pedido-2",
      }),
    ).toBe(300_000);
  });

  it.each(["AGUARDANDO_FINANCEIRO", "APROVADO"] as const)(
    "reserves the total of an order in %s",
    (status) => {
      expect(
        somarPedidosNaoFaturados({
          pedidos: [order({ status, totalCentavos: 200_000 })],
          pedidosFaturados: [],
        }),
      ).toBe(200_000);
    },
  );

  it("skips orders that do not use credit", () => {
    expect(
      somarPedidosNaoFaturados({
        pedidos: (
          [
            "RASCUNHO",
            "BLOQUEADO_POR_CREDITO",
            "ERRO_DE_ENVIO",
            "RECUSADO",
          ] as const
        ).map((status, index) =>
          order({ id: `pedido-${String(index)}`, status }),
        ),
        pedidosFaturados: [],
      }),
    ).toBe(0);
  });
});

describe("listOverdueReceivables", () => {
  it("lists unpaid ERP receivables due before today, oldest first, with days overdue", () => {
    expect(
      listOverdueReceivables(
        [
          receivable({
            numero: "NF-3",
            valorCentavos: 300_000,
            vencimento: "2026-11-17",
          }),
          receivable({
            numero: "NF-1",
            parcela: 2,
            valorCentavos: 120_000,
            vencimento: "2026-10-28",
          }),
          receivable({ numero: "NF-4", vencimento: today }),
          receivable({
            numero: "NF-5",
            vencimento: "2026-11-01",
            status: "PAGO",
          }),
          receivable({
            numero: "NF-6",
            vencimento: "2026-11-01",
            origem: "PLANILHA",
          }),
        ],
        today,
      ),
    ).toEqual([
      {
        numero: "NF-1",
        parcela: 2,
        valorCentavos: 120_000,
        vencimento: "2026-10-28",
        diasEmAtraso: 30,
      },
      {
        numero: "NF-3",
        parcela: 1,
        valorCentavos: 300_000,
        vencimento: "2026-11-17",
        diasEmAtraso: 10,
      },
    ]);
  });

  it("orders receivables with the same due date by number and installment", () => {
    const overdue = listOverdueReceivables(
      [
        receivable({ numero: "NF-200", parcela: 2, vencimento: "2026-11-17" }),
        receivable({ numero: "NF-100", parcela: 2, vencimento: "2026-11-17" }),
        receivable({ numero: "NF-100", parcela: 1, vencimento: "2026-11-17" }),
      ],
      today,
    );

    expect(
      overdue.map(({ numero, parcela }) => `${numero}/${String(parcela)}`),
    ).toEqual(["NF-100/1", "NF-100/2", "NF-200/2"]);
  });

  it("returns an empty list when nothing is overdue", () => {
    expect(
      listOverdueReceivables([receivable({ vencimento: "2026-12-01" })], today),
    ).toEqual([]);
  });
});

describe("listSentErpOrderNumbers", () => {
  it("returns only order numbers of sent orders that have one", () => {
    expect(
      listSentErpOrderNumbers([
        order({ status: "ENVIADO_AO_ERP", numeroErp: "5001" }),
        order({ status: "ENVIADO_AO_ERP", numeroErp: null }),
        order({ status: "ENVIANDO", numeroErp: "5002" }),
        order({ status: "ERRO_DE_ENVIO", numeroErp: "5003" }),
      ]),
    ).toEqual(["5001"]);
  });
});
