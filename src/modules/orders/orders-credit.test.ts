import { describe, expect, it } from "vitest";

import type { StatusPedido } from "../../shared/database/generated/enums.js";
import {
  ErpIndisponivelError,
  ErpLimiteDeUsoError,
  ErpRecusouError,
} from "../../shared/erp/erp-client.service.js";
import {
  CreditoNaoConferidoError,
  OrderNotFoundError,
  OrdersService,
  PedidoNaoEstaEnviandoError,
} from "./orders.service.js";
import {
  erpCliente,
  erpTitulo,
  FakeErpCreditReader,
} from "./orders-credit-test-doubles.js";
import {
  c9001,
  c9002,
  InMemoryOrdersRepository,
  patricia,
} from "./orders-test-doubles.js";

const MOTIVO_BLOQUEIO = "Total acima do limite disponível";

// 2026-11-30 12:00 in Recife.
const now = () => new Date("2026-11-30T15:00:00.000Z");

function setup() {
  const repository = new InMemoryOrdersRepository();
  const erp = new FakeErpCreditReader();
  // C9001 in the ERP: limit 1,000,000 cents, ATIVO, no receivables.
  erp.clientes.set(c9001.codigoErp, erpCliente(c9001.codigoErp));
  const service = new OrdersService(repository, now, erp);

  /** An order of C9001 by Patrícia in `status`, with a total and ERP number. */
  function order(
    status: StatusPedido,
    totalCentavos: number,
    numeroErp: string | null = null,
  ): string {
    const id = repository.addOrder(c9001.id, patricia.id, status);
    const stored = repository.orders.get(id);
    if (stored === undefined) throw new Error("Order not stored.");
    stored.totalCentavos = totalCentavos;
    stored.numeroErp = numeroErp;
    return id;
  }

  return { repository, erp, service, order };
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
}

describe("conferirCredito: order within the available credit", () => {
  it("lets an order equal to the available credit be sent", async () => {
    const { erp, service, order } = setup();
    erp.titulos.set(c9001.codigoErp, [
      erpTitulo(c9001.codigoErp, { valorCentavos: 500_000 }),
    ]);
    const id = order("ENVIANDO", 500_000);

    const result = await service.conferirCredito(id, patricia.id);

    expect(result).toEqual({
      podeEnviar: true,
      motivo: null,
      statusClienteErp: "ATIVO",
      credito: {
        limiteCreditoCentavos: 1_000_000,
        emAbertoCentavos: 500_000,
        vencidoCentavos: 0,
        pedidosNaoFaturadosCentavos: 0,
        limiteDisponivelCentavos: 500_000,
      },
      totalCentavos: 500_000,
      excedenteCentavos: 0,
    });
  });

  it("keeps the order's status and history when it can be sent", async () => {
    const { repository, service, order } = setup();
    const id = order("ENVIANDO", 100_000);
    const before = structuredClone(repository.orders.get(id));

    await service.conferirCredito(id, patricia.id);

    expect(repository.orders.get(id)).toEqual(before);
  });

  it("uses the ERP limit and receivables of the moment, not the saved ones", async () => {
    const { repository, erp, service, order } = setup();
    // Saved by the last sync: limit 2,000,000 and no receivables.
    repository.receivables.set(c9001.id, []);
    erp.clientes.set(
      c9001.codigoErp,
      erpCliente(c9001.codigoErp, { limiteCreditoCentavos: 800_000 }),
    );
    erp.titulos.set(c9001.codigoErp, [
      erpTitulo(c9001.codigoErp, { valorCentavos: 400_000 }),
    ]);
    const id = order("ENVIANDO", 100_000);

    const result = await service.conferirCredito(id, patricia.id);

    expect(result.credito?.limiteDisponivelCentavos).toBe(400_000);
    // ERP data is read, never saved: the sync saves it.
    expect(repository.clients.get(c9001.id)?.limiteCreditoCentavos).toBe(
      2_000_000,
    );
  });

  it("decides overdue by the due date, not by the ERP status", async () => {
    const { erp, service, order } = setup();
    erp.titulos.set(c9001.codigoErp, [
      erpTitulo(c9001.codigoErp, {
        valorCentavos: 200_000,
        vencimento: "2026-11-29",
        status: "EM_ABERTO",
      }),
      erpTitulo(c9001.codigoErp, {
        valorCentavos: 50_000,
        status: "PAGO",
        pagamento: "2026-11-25",
      }),
    ]);
    const id = order("ENVIANDO", 100_000);

    const result = await service.conferirCredito(id, patricia.id);

    expect(result.credito).toMatchObject({
      emAbertoCentavos: 0,
      vencidoCentavos: 200_000,
      limiteDisponivelCentavos: 800_000,
    });
  });

  it("reads every page of the client's receivables, 50 at a time", async () => {
    const { erp, service, order } = setup();
    erp.titulos.set(
      c9001.codigoErp,
      Array.from({ length: 120 }, () =>
        erpTitulo(c9001.codigoErp, { valorCentavos: 1_000 }),
      ),
    );
    const id = order("ENVIANDO", 100_000);

    const result = await service.conferirCredito(id, patricia.id);

    expect(result.credito?.emAbertoCentavos).toBe(120_000);
    expect(erp.calls).toEqual([
      "getCliente C9001",
      "listTitulos C9001 1 50",
      "listTitulos C9001 2 50",
      "listTitulos C9001 3 50",
    ]);
  });
});

describe("conferirCredito: only an order being sent", () => {
  it.each([
    "RASCUNHO",
    "BLOQUEADO_POR_CREDITO",
    "ENVIADO_AO_ERP",
    "ERRO_DE_ENVIO",
  ] as const)(
    "fails for an order in %s without calling the ERP or changing the order",
    async (status) => {
      const { repository, erp, service, order } = setup();
      const id = order(status, 100_000);
      const before = structuredClone(repository.orders.get(id));

      const reason = await rejection(service.conferirCredito(id, patricia.id));

      expect(reason).toBeInstanceOf(PedidoNaoEstaEnviandoError);
      expect(erp.calls).toEqual([]);
      expect(repository.orders.get(id)).toEqual(before);
    },
  );
});

describe("conferirCredito: the block by credit", () => {
  it("moves an order above the available credit from ENVIANDO to BLOQUEADO_POR_CREDITO, with one history entry", async () => {
    const { repository, erp, service, order } = setup();
    erp.titulos.set(c9001.codigoErp, [
      erpTitulo(c9001.codigoErp, { valorCentavos: 500_000 }),
    ]);
    const id = order("ENVIANDO", 500_001);
    const historyBefore = repository.orders.get(id)?.historico.length ?? 0;

    await service.conferirCredito(id, patricia.id);

    const stored = repository.orders.get(id);
    expect(stored?.status).toBe("BLOQUEADO_POR_CREDITO");
    expect(stored?.historico).toHaveLength(historyBefore + 1);
    expect(stored?.historico.at(-1)).toMatchObject({
      de: "ENVIANDO",
      para: "BLOQUEADO_POR_CREDITO",
      usuario: { id: patricia.id },
      motivo: MOTIVO_BLOQUEIO,
    });
  });

  it("keeps an order within the available credit in ENVIANDO, without a history entry", async () => {
    const { repository, service, order } = setup();
    const id = order("ENVIANDO", 1_000_000);
    const before = structuredClone(repository.orders.get(id));

    const result = await service.conferirCredito(id, patricia.id);

    expect(result.podeEnviar).toBe(true);
    expect(repository.orders.get(id)).toEqual(before);
  });

  it("does not overwrite an order that left ENVIANDO while the ERP was read", async () => {
    const { repository, erp, service, order } = setup();
    const id = order("ENVIANDO", 1_500_000);
    // BACK-08 resumed the sending in the meantime.
    erp.beforeListTitulos = () => {
      repository.setStatus(id, "ENVIADO_AO_ERP");
    };
    const historyBefore = structuredClone(repository.orders.get(id)?.historico);

    const reason = await rejection(service.conferirCredito(id, patricia.id));

    expect(reason).toBeInstanceOf(PedidoNaoEstaEnviandoError);
    expect(repository.orders.get(id)?.status).toBe("ENVIADO_AO_ERP");
    expect(repository.orders.get(id)?.historico).toEqual(historyBefore);
  });
});

describe("conferirCredito: expired contract before credit (PM review of PR #64)", () => {
  it("returns CONTRATO_VENCIDO without reading receivables or writing the credit block", async () => {
    const { repository, erp, service, order } = setup();
    repository.contracts.set(c9001.id, [
      { inicio: "2025-01-01", fim: "2026-11-29" },
    ]);
    const id = order("ENVIANDO", 1_500_000);
    const before = structuredClone(repository.orders.get(id));
    erp.beforeListTitulos = () => {
      throw new Error("Receivables must not be read.");
    };

    const result = await service.conferirCredito(id, patricia.id);

    expect(result).toEqual({
      podeEnviar: false,
      motivo: "CONTRATO_VENCIDO",
      statusClienteErp: "ATIVO",
      contratoVencidoEm: "2026-11-29",
      credito: null,
      totalCentavos: 1_500_000,
      excedenteCentavos: null,
    });
    expect(repository.orders.get(id)).toEqual(before);
  });

  it("checks the active customer before the contract", async () => {
    const { repository, erp, service, order } = setup();
    repository.contracts.set(c9001.id, [
      { inicio: "2025-01-01", fim: "2026-11-29" },
    ]);
    erp.clientes.set(
      c9001.codigoErp,
      erpCliente(c9001.codigoErp, { status: "BLOQUEADO" }),
    );
    const id = order("ENVIANDO", 100_000);

    const result = await service.conferirCredito(id, patricia.id);

    expect(result.motivo).toBe("CLIENTE_NAO_ATIVO");
  });
});

describe("conferirCredito: order above the available credit", () => {
  it("refuses an order one cent above the available credit, with the excess", async () => {
    const { erp, service, order } = setup();
    erp.titulos.set(c9001.codigoErp, [
      erpTitulo(c9001.codigoErp, { valorCentavos: 500_000 }),
    ]);
    const id = order("ENVIANDO", 500_001);

    const result = await service.conferirCredito(id, patricia.id);

    expect(result).toMatchObject({
      podeEnviar: false,
      motivo: "CREDITO_INSUFICIENTE",
      credito: { limiteDisponivelCentavos: 500_000 },
      totalCentavos: 500_001,
      excedenteCentavos: 1,
    });
  });

  it("deducts an order sent and not invoiced, so two orders cannot pass the limit together", async () => {
    const { service, order } = setup();
    order("ENVIADO_AO_ERP", 600_000, "5001");
    const id = order("ENVIANDO", 600_000);

    const result = await service.conferirCredito(id, patricia.id);

    expect(result).toMatchObject({
      podeEnviar: false,
      motivo: "CREDITO_INSUFICIENTE",
      credito: {
        pedidosNaoFaturadosCentavos: 600_000,
        limiteDisponivelCentavos: 400_000,
      },
      excedenteCentavos: 200_000,
    });
  });

  it("refuses an order when the available credit is already negative", async () => {
    const { erp, service, order } = setup();
    erp.titulos.set(c9001.codigoErp, [
      erpTitulo(c9001.codigoErp, { valorCentavos: 1_050_000 }),
    ]);
    const id = order("ENVIANDO", 100_000);

    const result = await service.conferirCredito(id, patricia.id);

    expect(result).toMatchObject({
      podeEnviar: false,
      motivo: "CREDITO_INSUFICIENTE",
      excedenteCentavos: 150_000,
    });
  });
});

describe("conferirCredito: unbilled orders", () => {
  it("counts an order invoiced after the last sync once, as a receivable", async () => {
    const { erp, service, order } = setup();
    order("ENVIADO_AO_ERP", 300_000, "5001");
    erp.titulos.set(c9001.codigoErp, [
      erpTitulo(c9001.codigoErp, { pedidoErp: 5_001, valorCentavos: 300_000 }),
    ]);
    const id = order("ENVIANDO", 100_000);

    const result = await service.conferirCredito(id, patricia.id);

    expect(result.credito).toMatchObject({
      emAbertoCentavos: 300_000,
      pedidosNaoFaturadosCentavos: 0,
      limiteDisponivelCentavos: 700_000,
    });
  });

  it("does not deduct an order whose receivable is already paid", async () => {
    const { erp, service, order } = setup();
    order("ENVIADO_AO_ERP", 300_000, "5001");
    erp.titulos.set(c9001.codigoErp, [
      erpTitulo(c9001.codigoErp, {
        pedidoErp: 5_001,
        valorCentavos: 300_000,
        status: "PAGO",
        pagamento: "2026-11-28",
      }),
    ]);
    const id = order("ENVIANDO", 100_000);

    const result = await service.conferirCredito(id, patricia.id);

    expect(result.credito?.limiteDisponivelCentavos).toBe(1_000_000);
  });

  it("deducts another order being sent, but not the order being checked", async () => {
    const { service, order } = setup();
    order("ENVIANDO", 200_000);
    const id = order("ENVIANDO", 800_000);

    const result = await service.conferirCredito(id, patricia.id);

    expect(result).toMatchObject({
      podeEnviar: true,
      credito: {
        pedidosNaoFaturadosCentavos: 200_000,
        limiteDisponivelCentavos: 800_000,
      },
      excedenteCentavos: 0,
    });
  });

  it("does not deduct orders in other statuses", async () => {
    const { service, order } = setup();
    for (const status of [
      "RASCUNHO",
      "BLOQUEADO_POR_CREDITO",
      "ERRO_DE_ENVIO",
    ] as const) {
      order(status, 300_000);
    }
    const id = order("ENVIANDO", 100_000);

    const result = await service.conferirCredito(id, patricia.id);

    expect(result.credito?.pedidosNaoFaturadosCentavos).toBe(0);
  });
});

describe("conferirCredito: client no longer active", () => {
  it.each(["BLOQUEADO", "INATIVO"] as const)(
    "refuses a client %s in the ERP without changing the order",
    async (status) => {
      const { repository, erp, service, order } = setup();
      erp.clientes.set(
        c9001.codigoErp,
        erpCliente(c9001.codigoErp, { status }),
      );
      const id = order("ENVIANDO", 100_000);
      const before = structuredClone(repository.orders.get(id));

      const result = await service.conferirCredito(id, patricia.id);

      expect(result).toEqual({
        podeEnviar: false,
        motivo: "CLIENTE_NAO_ATIVO",
        statusClienteErp: status,
        credito: null,
        totalCentavos: 100_000,
        excedenteCentavos: null,
      });
      expect(repository.orders.get(id)).toEqual(before);
      // The receivables are not read: one ERP call saved.
      expect(erp.calls).toEqual(["getCliente C9001"]);
    },
  );

  it("refuses a client the ERP no longer has", async () => {
    const { erp, service, order } = setup();
    erp.clientes.delete(c9001.codigoErp);
    const id = order("ENVIANDO", 100_000);

    const result = await service.conferirCredito(id, patricia.id);

    expect(result).toMatchObject({
      podeEnviar: false,
      motivo: "CLIENTE_NAO_ATIVO",
      statusClienteErp: "NAO_ENCONTRADO_NO_ERP",
    });
  });
});

describe("conferirCredito: ERP unavailable", () => {
  it.each([
    ["the ERP is down", new ErpIndisponivelError()],
    ["the ERP usage limit is reached", new ErpLimiteDeUsoError(30)],
    ["the ERP refuses the request", new ErpRecusouError(422, "Invalid")],
  ])(
    "fails with its own error when %s reading the client",
    async (_case, error) => {
      const { repository, erp, service, order } = setup();
      erp.getClienteError = error;
      const id = order("ENVIANDO", 100_000);
      const before = structuredClone(repository.orders.get(id));

      const reason = await rejection(service.conferirCredito(id, patricia.id));

      expect(reason).toBeInstanceOf(CreditoNaoConferidoError);
      expect(repository.orders.get(id)).toEqual(before);
    },
  );

  it("fails with its own error when the ERP goes down on a later page", async () => {
    const { erp, service, order } = setup();
    erp.titulos.set(
      c9001.codigoErp,
      Array.from({ length: 60 }, () => erpTitulo(c9001.codigoErp)),
    );
    erp.listTitulosError = { pagina: 2, error: new ErpIndisponivelError() };
    const id = order("ENVIANDO", 100_000);

    const reason = await rejection(service.conferirCredito(id, patricia.id));

    expect(reason).toBeInstanceOf(CreditoNaoConferidoError);
  });

  it("answers not found for an order that does not exist", async () => {
    const { service } = setup();

    const reason = await rejection(
      service.conferirCredito(
        "5c3d2e1f-0a9b-4c8d-8e7f-6a5b4c3d9999",
        patricia.id,
      ),
    );

    expect(reason).toBeInstanceOf(OrderNotFoundError);
  });
});

describe("credit of an order with unbilled orders", () => {
  it("deducts the client's unbilled orders and the draft's own total", async () => {
    const { service, order } = setup();
    order("ENVIADO_AO_ERP", 300_000, "5001");
    const id = order("RASCUNHO", 100_000);

    const read = await service.getOrder(patricia, id);

    expect(read.credito).toEqual({
      limiteCreditoCentavos: 2_000_000,
      emAbertoCentavos: 0,
      vencidoCentavos: 0,
      pedidosNaoFaturadosCentavos: 300_000,
      limiteDisponivelCentavos: 1_700_000,
    });
    expect(read.disponivelAposPedidoCentavos).toBe(1_600_000);
  });

  it("does not deduct an order whose ERP number a saved receivable mentions", async () => {
    const { repository, service, order } = setup();
    order("ENVIADO_AO_ERP", 300_000, "5001");
    repository.invoicedOrderNumbers.set(c9001.id, ["5001"]);
    const id = order("RASCUNHO", 100_000);

    const read = await service.getOrder(patricia, id);

    expect(read.credito.pedidosNaoFaturadosCentavos).toBe(0);
  });

  it.each(["RASCUNHO", "BLOQUEADO_POR_CREDITO"] as const)(
    "deducts the order's own total while it is %s",
    async (status) => {
      const { service, order } = setup();
      const id = order(status, 100_000);

      const read = await service.getOrder(patricia, id);

      expect(read.disponivelAposPedidoCentavos).toBe(1_900_000);
    },
  );

  it("does not deduct a sent order's total twice", async () => {
    const { service, order } = setup();
    const id = order("ENVIADO_AO_ERP", 300_000, "5001");

    const read = await service.getOrder(patricia, id);

    expect(read.credito.limiteDisponivelCentavos).toBe(1_700_000);
    expect(read.disponivelAposPedidoCentavos).toBe(1_700_000);
  });

  it.each(["ENVIANDO", "ERRO_DE_ENVIO", "APROVADO"] as const)(
    "returns the available credit itself while the order is %s",
    async (status) => {
      const { service, order } = setup();
      const id = order(status, 100_000);

      const read = await service.getOrder(patricia, id);

      expect(read.disponivelAposPedidoCentavos).toBe(
        read.credito.limiteDisponivelCentavos,
      );
    },
  );
});

describe("conferirCredito: reservations by client", () => {
  it("ignores a failed sending for another client", async () => {
    const { repository, service, order } = setup();
    const otherOrder = repository.orders.get(
      repository.addOrder(c9002.id, patricia.id, "ERRO_DE_ENVIO"),
    );
    if (otherOrder === undefined) throw new Error("Order not stored.");
    otherOrder.totalCentavos = 900_000;
    const id = order("ENVIANDO", 1_000_000);

    const result = await service.conferirCredito(id, patricia.id);

    expect(result).toMatchObject({
      podeEnviar: true,
      credito: {
        pedidosNaoFaturadosCentavos: 0,
        limiteDisponivelCentavos: 1_000_000,
      },
    });
  });
});

describe("conferirCredito: saved ERP invoices", () => {
  it("releases the reservation when a saved ERP invoice is linked to another client code", async () => {
    const { repository, service, order } = setup();
    order("ENVIADO_AO_ERP", 300_000, "5001");
    repository.invoicedOrderNumbers.set("another-client", ["5001"]);
    const id = order("ENVIANDO", 800_000);

    const result = await service.conferirCredito(id, patricia.id);

    expect(result).toMatchObject({
      podeEnviar: true,
      credito: {
        pedidosNaoFaturadosCentavos: 0,
        limiteDisponivelCentavos: 1_000_000,
      },
      excedenteCentavos: 0,
    });
  });
});

describe("conferirCredito: finance approval", () => {
  it.each([
    {
      name: "approved and being sent",
      laterStatus: "ENVIANDO",
      clientStatus: "ATIVO",
      expected: { podeEnviar: true, motivo: null, excedenteCentavos: 200_000 },
      finalStatus: "ENVIANDO",
    },
    {
      name: "retried after a sending error",
      laterStatus: "ERRO_DE_ENVIO",
      clientStatus: "ATIVO",
      expected: { podeEnviar: true, motivo: null, excedenteCentavos: 200_000 },
      finalStatus: "ENVIANDO",
    },
    {
      name: "edited after approval",
      laterStatus: "RASCUNHO",
      clientStatus: "ATIVO",
      expected: {
        podeEnviar: false,
        motivo: "CREDITO_INSUFICIENTE",
        excedenteCentavos: 200_000,
      },
      finalStatus: "BLOQUEADO_POR_CREDITO",
    },
    {
      name: "client blocked after approval",
      laterStatus: "ENVIANDO",
      clientStatus: "BLOQUEADO",
      expected: {
        podeEnviar: false,
        motivo: "CLIENTE_NAO_ATIVO",
        statusClienteErp: "BLOQUEADO",
      },
      finalStatus: "ENVIANDO",
    },
  ] as const)(
    "checks an order $name",
    async ({ laterStatus, clientStatus, expected, finalStatus }) => {
      const { repository, erp, service, order } = setup();
      const id = order("ENVIANDO", 1_200_000);
      const stored = repository.orders.get(id);
      if (stored === undefined) throw new Error("Order not stored.");
      const statuses: StatusPedido[] =
        laterStatus === "ENVIANDO"
          ? ["APROVADO", "ENVIANDO"]
          : ["APROVADO", "ENVIANDO", laterStatus, "ENVIANDO"];
      stored.historico = statuses.map((para, index) => ({
        de: statuses[index - 1] ?? "AGUARDANDO_FINANCEIRO",
        para,
        usuario: { id: patricia.id, nome: "Salesperson" },
        motivo: null,
        em: new Date(now().getTime() + index * 1_000),
      }));
      erp.clientes.set(
        c9001.codigoErp,
        erpCliente(c9001.codigoErp, { status: clientStatus }),
      );

      const result = await service.conferirCredito(id, patricia.id);

      expect(result).toMatchObject(expected);
      expect(repository.orders.get(id)).toMatchObject({ status: finalStatus });
      expect(repository.orders.get(id)?.historico).toHaveLength(
        statuses.length + (finalStatus === "BLOQUEADO_POR_CREDITO" ? 1 : 0),
      );
    },
  );
});

describe("credit of an order awaiting finance", () => {
  it("excludes its own reservation from the credit position and deducts it once after the order", async () => {
    const { service, order } = setup();
    order("APROVADO", 200_000);
    const id = order("AGUARDANDO_FINANCEIRO", 300_000);

    const result = await service.getOrder(patricia, id);

    expect(result.credito).toMatchObject({
      pedidosNaoFaturadosCentavos: 200_000,
      limiteDisponivelCentavos: 1_800_000,
    });
    expect(result.disponivelAposPedidoCentavos).toBe(1_500_000);
  });
});
