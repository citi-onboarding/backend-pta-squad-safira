import { describe, expect, it } from "vitest";

import type { StatusPedido } from "../../shared/database/generated/enums.js";
import type { SetItemsBody } from "./orders.schemas.js";
import {
  OrderNotFoundError,
  OrderRuleError,
  OrdersService,
} from "./orders.service.js";
import {
  c9001,
  c9002,
  c9003,
  c9101,
  financeiro,
  gerente,
  InMemoryOrdersRepository,
  inativo,
  juliana,
  manyProducts,
  p9001,
  p9002,
  patricia,
  product,
  semVendedor,
} from "./orders-test-doubles.js";
import { FakeErpCreditReader } from "./orders-credit-test-doubles.js";

// 2026-11-30 12:00 in Recife.
const now = () => new Date("2026-11-30T15:00:00.000Z");

function setup() {
  const repository = new InMemoryOrdersRepository();
  // The credit check is tested in orders-credit.test.ts; these tests never
  // reach the ERP.
  const service = new OrdersService(repository, now, new FakeErpCreditReader());
  return { repository, service };
}

function items(...lines: [string, number][]): SetItemsBody {
  return {
    itens: lines.map(([produtoId, quantidade]) => ({ produtoId, quantidade })),
  };
}

async function ruleError(promise: Promise<unknown>): Promise<OrderRuleError> {
  const error: unknown = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(OrderRuleError);
  return error as OrderRuleError;
}

describe("opening an order draft", () => {
  it("creates a RASCUNHO with no items and a history entry from no status", async () => {
    const { service } = setup();

    const { order, created } = await service.openDraft(patricia, c9001.id);

    expect(created).toBe(true);
    expect(order).toMatchObject({
      numero: 1,
      status: "RASCUNHO",
      cliente: {
        id: c9001.id,
        codigoErp: "C9001",
        razaoSocial: "Construtora Exemplo Ltda",
        status: "ATIVO",
      },
      vendedor: { codigoVendedor: "Patrícia Lins", nome: "Patrícia" },
      criadoPor: { id: patricia.id, nome: "Patrícia" },
      itens: [],
      totalCentavos: 0,
      numeroErp: null,
    });
    expect(order.historico).toEqual([
      {
        de: null,
        para: "RASCUNHO",
        usuario: { id: patricia.id, nome: "Patrícia" },
        motivo: null,
        em: expect.any(String) as string,
      },
    ]);
  });

  it("returns the RASCUNHO of the same client and user instead of creating one", async () => {
    const { repository, service } = setup();
    const first = await service.openDraft(patricia, c9001.id);

    const second = await service.openDraft(patricia, c9001.id);

    expect(second.created).toBe(false);
    expect(second.order.id).toBe(first.order.id);
    expect(repository.orders.size).toBe(1);
  });

  it("does not reuse another user's draft", async () => {
    const { repository, service } = setup();
    const theirs = await service.openDraft(patricia, c9001.id);

    const mine = await service.openDraft(gerente, c9001.id);

    expect(mine.created).toBe(true);
    expect(mine.order.id).not.toBe(theirs.order.id);
    expect(mine.order.criadoPor.id).toBe(gerente.id);
    expect(repository.orders.size).toBe(2);
  });

  it("returns the user's BLOQUEADO_POR_CREDITO order for the client instead of creating one", async () => {
    const { repository, service } = setup();
    const blocked = repository.addOrder(
      c9001.id,
      patricia.id,
      "BLOQUEADO_POR_CREDITO",
    );

    const { order, created } = await service.openDraft(patricia, c9001.id);

    expect(created).toBe(false);
    expect(order.id).toBe(blocked);
    expect(order.status).toBe("BLOQUEADO_POR_CREDITO");
    expect(repository.orders.size).toBe(1);
  });

  it.each([
    [c9002.id, "CLIENTE_BLOQUEADO"],
    [c9003.id, "CLIENTE_INATIVO"],
  ])(
    "refuses a client that is not ATIVO (%s) with %s",
    async (clienteId, codigo) => {
      const { repository, service } = setup();

      const error = await ruleError(service.openDraft(patricia, clienteId));

      expect(error.codigo).toBe(codigo);
      expect(error.produtoId).toBeUndefined();
      expect(repository.orders.size).toBe(0);
    },
  );

  it("refuses a blocked client before reusing its old draft", async () => {
    const { repository, service } = setup();
    repository.addOrder(c9002.id, patricia.id, "RASCUNHO");

    const error = await ruleError(service.openDraft(patricia, c9002.id));

    expect(error.codigo).toBe("CLIENTE_BLOQUEADO");
  });

  it("answers not found for a client of another portfolio, before its status", async () => {
    const { repository, service } = setup();
    repository.clients.set(c9101.id, { ...c9101, status: "BLOQUEADO" });

    await expect(service.openDraft(patricia, c9101.id)).rejects.toBeInstanceOf(
      OrderNotFoundError,
    );
    expect(repository.orders.size).toBe(0);
  });

  it("lets the sales manager open a draft for any portfolio", async () => {
    const { service } = setup();

    const { created } = await service.openDraft(gerente, c9101.id);

    expect(created).toBe(true);
  });
});

describe("setting the order items", () => {
  async function draft() {
    const context = setup();
    const { order } = await context.service.openDraft(patricia, c9001.id);
    return { ...context, orderId: order.id };
  }

  it("uses the table prices and sums the subtotals", async () => {
    const { service, orderId } = await draft();

    const order = await service.setItems(
      patricia,
      orderId,
      items([p9001.id, 2], [p9002.id, 10]),
    );

    expect(order.itens).toEqual([
      {
        produtoId: p9001.id,
        codigoErp: "P9001",
        descricao: "Cabo flexível 2,5 mm² 100 m",
        unidade: "rolo",
        quantidade: 2,
        precoUnitarioCentavos: 28_990,
        subtotalCentavos: 57_980,
      },
      expect.objectContaining({
        produtoId: p9002.id,
        quantidade: 10,
        precoUnitarioCentavos: 4_750,
        subtotalCentavos: 47_500,
      }),
    ]);
    expect(order.totalCentavos).toBe(105_480);
  });

  it("ignores a price sent in the body", async () => {
    const { service, orderId } = await draft();
    const body = {
      itens: [{ produtoId: p9001.id, quantidade: 1, precoUnitarioCentavos: 1 }],
    } as unknown as SetItemsBody;

    const order = await service.setItems(patricia, orderId, body);

    expect(order.itens[0]?.precoUnitarioCentavos).toBe(28_990);
    expect(order.totalCentavos).toBe(28_990);
  });

  it("keeps the lines in the order each product first appeared", async () => {
    const { service, orderId } = await draft();

    await service.setItems(
      patricia,
      orderId,
      items([p9002.id, 1], [p9001.id, 2], [p9002.id, 4]),
    );
    const order = await service.getOrder(patricia, orderId);

    expect(
      order.itens.map(({ produtoId, quantidade }) => [produtoId, quantidade]),
    ).toEqual([
      [p9002.id, 5],
      [p9001.id, 2],
    ]);
  });

  it("sums lines of the same product into one line", async () => {
    const { service, orderId } = await draft();

    const order = await service.setItems(
      patricia,
      orderId,
      items([p9001.id, 2], [p9002.id, 1], [p9001.id, 3]),
    );

    expect(
      order.itens.map(({ produtoId, quantidade }) => [produtoId, quantidade]),
    ).toEqual([
      [p9001.id, 5],
      [p9002.id, 1],
    ]);
  });

  it("refuses a 51st line with LIMITE_DE_ITENS and keeps the items", async () => {
    const { service, orderId } = await draft();
    await service.setItems(patricia, orderId, items([p9001.id, 1]));
    const lines = manyProducts
      .slice(0, 51)
      .map(({ id }): [string, number] => [id, 1]);

    const error = await ruleError(
      service.setItems(patricia, orderId, items(...lines)),
    );

    expect(error.codigo).toBe("LIMITE_DE_ITENS");
    expect(error.produtoId).toBeUndefined();
    const order = await service.getOrder(patricia, orderId);
    expect(order.itens.map(({ produtoId }) => produtoId)).toEqual([p9001.id]);
  });

  it("counts the lines after summing repeated products", async () => {
    const { service, orderId } = await draft();
    const lines = manyProducts
      .slice(0, 50)
      .map(({ id }): [string, number] => [id, 1]);
    const first = manyProducts[0];
    if (first === undefined) throw new Error("Missing fixture.");

    const order = await service.setItems(
      patricia,
      orderId,
      items(...lines, [first.id, 1]),
    );

    expect(order.itens).toHaveLength(50);
    expect(order.itens[0]?.quantidade).toBe(2);
  });

  it.each([0, 1.5, 10_000, -1])(
    "refuses a quantity of %s with QUANTIDADE_INVALIDA and the product",
    async (quantidade) => {
      const { service, orderId } = await draft();
      await service.setItems(patricia, orderId, items([p9002.id, 1]));

      const error = await ruleError(
        service.setItems(
          patricia,
          orderId,
          items([p9002.id, 1], [p9001.id, quantidade]),
        ),
      );

      expect(error.codigo).toBe("QUANTIDADE_INVALIDA");
      expect(error.produtoId).toBe(p9001.id);
      const order = await service.getOrder(patricia, orderId);
      expect(order.itens).toHaveLength(1);
    },
  );

  it("refuses an invalid line even when the summed quantity would be valid", async () => {
    const { service, orderId } = await draft();

    const error = await ruleError(
      service.setItems(patricia, orderId, items([p9001.id, 0], [p9001.id, 3])),
    );

    expect(error.codigo).toBe("QUANTIDADE_INVALIDA");
    expect(error.produtoId).toBe(p9001.id);
  });

  it("refuses a summed quantity above 9999", async () => {
    const { service, orderId } = await draft();

    const error = await ruleError(
      service.setItems(
        patricia,
        orderId,
        items([p9001.id, 5_000], [p9001.id, 5_000]),
      ),
    );

    expect(error.codigo).toBe("QUANTIDADE_INVALIDA");
    expect(error.produtoId).toBe(p9001.id);
  });

  it("refuses an inactive product with PRODUTO_INATIVO and the product", async () => {
    const { service, orderId } = await draft();

    const error = await ruleError(
      service.setItems(patricia, orderId, items([inativo.id, 1])),
    );

    expect(error.codigo).toBe("PRODUTO_INATIVO");
    expect(error.produtoId).toBe(inativo.id);
  });

  it("refuses a line whose subtotal is above the database limit, with the product", async () => {
    const { repository, service, orderId } = await draft();
    // 9999 × 300000 = 2999700000 cents, above 2147483647.
    const caro = product(200, { precoTabelaCentavos: 300_000 });
    repository.products.set(caro.id, caro);

    const error = await ruleError(
      service.setItems(
        patricia,
        orderId,
        items([p9001.id, 1], [caro.id, 9_999]),
      ),
    );

    expect(error.codigo).toBe("VALOR_ACIMA_DO_PERMITIDO");
    expect(error.produtoId).toBe(caro.id);
    expect(repository.orders.get(orderId)?.itens).toEqual([]);
  });

  it("refuses an order total above the database limit, without a product", async () => {
    const { repository, service, orderId } = await draft();
    // 50 × 9999 × 4750 = 2374762500 cents; each subtotal is 47495250.
    const lines = manyProducts.slice(0, 50).map(({ id }): [string, number] => {
      const row = repository.products.get(id);
      if (row === undefined) throw new Error("Missing fixture.");
      repository.products.set(id, { ...row, precoTabelaCentavos: 4_750 });
      return [id, 9_999];
    });

    const error = await ruleError(
      service.setItems(patricia, orderId, items(...lines)),
    );

    expect(error.codigo).toBe("VALOR_ACIMA_DO_PERMITIDO");
    expect(error.produtoId).toBeUndefined();
    expect(repository.orders.get(orderId)?.itens).toEqual([]);
  });

  it("refuses an unknown product with PRODUTO_NAO_ENCONTRADO and the product", async () => {
    const { service, orderId } = await draft();
    const unknown = "7b2e4d3f-9c8e-4f6a-8b1c-2d3e4f5a9999";

    const error = await ruleError(
      service.setItems(patricia, orderId, items([p9001.id, 1], [unknown, 1])),
    );

    expect(error.codigo).toBe("PRODUTO_NAO_ENCONTRADO");
    expect(error.produtoId).toBe(unknown);
  });

  it("accepts an empty list and leaves the order with total 0", async () => {
    const { service, orderId } = await draft();
    await service.setItems(patricia, orderId, items([p9001.id, 1]));

    const order = await service.setItems(patricia, orderId, { itens: [] });

    expect(order.itens).toEqual([]);
    expect(order.totalCentavos).toBe(0);
  });

  it.each<StatusPedido>([
    "ENVIANDO",
    "ENVIADO_AO_ERP",
    "ERRO_DE_ENVIO",
    "AGUARDANDO_FINANCEIRO",
    "APROVADO",
    "RECUSADO",
  ])(
    "refuses changes to an order in %s with STATUS_NAO_EDITAVEL",
    async (status) => {
      const { repository, service } = setup();
      const orderId = repository.addOrder(c9001.id, patricia.id, status);

      const error = await ruleError(
        service.setItems(patricia, orderId, items([p9001.id, 1])),
      );

      expect(error.codigo).toBe("STATUS_NAO_EDITAVEL");
      expect(error.produtoId).toBeUndefined();
      expect(repository.orders.get(orderId)).toMatchObject({
        status,
        itens: [],
      });
    },
  );

  it("answers STATUS_NAO_EDITAVEL before the rules of the items", async () => {
    const { repository, service } = setup();
    const orderId = repository.addOrder(c9001.id, patricia.id, "ENVIANDO");

    const error = await ruleError(
      service.setItems(patricia, orderId, items([inativo.id, 0])),
    );

    expect(error.codigo).toBe("STATUS_NAO_EDITAVEL");
  });

  it("checks the status on the locked row too", async () => {
    const { repository, service, orderId } = await draft();
    repository.beforeReplace = () => {
      repository.setStatus(orderId, "ENVIANDO");
    };

    const error = await ruleError(
      service.setItems(patricia, orderId, items([p9001.id, 1])),
    );

    expect(error.codigo).toBe("STATUS_NAO_EDITAVEL");
    expect(repository.orders.get(orderId)?.itens).toEqual([]);
  });

  it("brings a BLOQUEADO_POR_CREDITO order back to RASCUNHO and records it", async () => {
    const { repository, service } = setup();
    const orderId = repository.addOrder(
      c9001.id,
      patricia.id,
      "BLOQUEADO_POR_CREDITO",
    );

    const order = await service.setItems(
      patricia,
      orderId,
      items([p9001.id, 1]),
    );

    expect(order.status).toBe("RASCUNHO");
    expect(order.historico[0]).toMatchObject({
      de: "BLOQUEADO_POR_CREDITO",
      para: "RASCUNHO",
      usuario: { id: patricia.id, nome: "Patrícia" },
      motivo: null,
    });
    expect(order.historico).toHaveLength(3);
  });

  it("keeps a RASCUNHO a RASCUNHO without a history entry", async () => {
    const { service, orderId } = await draft();

    const order = await service.setItems(
      patricia,
      orderId,
      items([p9001.id, 1]),
    );

    expect(order.status).toBe("RASCUNHO");
    expect(order.historico).toHaveLength(1);
  });

  it("accepts changes when the client became BLOQUEADO after the draft", async () => {
    const { repository, service, orderId } = await draft();
    repository.clients.set(c9001.id, { ...c9001, status: "BLOQUEADO" });

    const order = await service.setItems(
      patricia,
      orderId,
      items([p9001.id, 1]),
    );

    expect(order.totalCentavos).toBe(28_990);
    expect(order.cliente.status).toBe("BLOQUEADO");
  });

  it("answers not found for an order of another portfolio and keeps it", async () => {
    const { repository, service, orderId } = await draft();

    await expect(
      service.setItems(juliana, orderId, items([p9001.id, 1])),
    ).rejects.toBeInstanceOf(OrderNotFoundError);
    expect(repository.orders.get(orderId)?.itens).toEqual([]);
  });
});

describe("reading an order", () => {
  it("shows the credit left after the order", async () => {
    const { repository, service } = setup();
    repository.clients.set(c9001.id, {
      ...c9001,
      limiteCreditoCentavos: 600_000,
    });
    repository.receivables.set(c9001.id, [
      {
        numero: "1001",
        parcela: 1,
        valorCentavos: 100_000,
        vencimento: "2026-12-15",
        status: "EM_ABERTO",
        origem: "ERP",
      },
    ]);
    const { order: opened } = await service.openDraft(patricia, c9001.id);
    await service.setItems(
      patricia,
      opened.id,
      items([p9001.id, 2], [p9002.id, 10]),
    );

    const order = await service.getOrder(patricia, opened.id);

    expect(order.credito).toEqual({
      limiteCreditoCentavos: 600_000,
      emAbertoCentavos: 100_000,
      vencidoCentavos: 0,
      pedidosNaoFaturadosCentavos: 0,
      limiteDisponivelCentavos: 500_000,
    });
    expect(order.disponivelAposPedidoCentavos).toBe(394_520);
  });

  it("shows a negative credit after an order above the available credit", async () => {
    const { repository, service } = setup();
    repository.clients.set(c9001.id, {
      ...c9001,
      limiteCreditoCentavos: 100_000,
    });
    const { order: opened } = await service.openDraft(patricia, c9001.id);
    await service.setItems(
      patricia,
      opened.id,
      items([p9001.id, 2], [p9002.id, 10]),
    );

    const order = await service.getOrder(patricia, opened.id);

    expect(order.disponivelAposPedidoCentavos).toBe(-5_480);
  });

  it("lists the history newest first", async () => {
    const { repository, service } = setup();
    const orderId = repository.addOrder(
      c9001.id,
      patricia.id,
      "BLOQUEADO_POR_CREDITO",
    );
    await service.setItems(patricia, orderId, items([p9001.id, 1]));

    const order = await service.getOrder(patricia, orderId);

    expect(order.historico.map(({ de, para }) => [de, para])).toEqual([
      ["BLOQUEADO_POR_CREDITO", "RASCUNHO"],
      ["RASCUNHO", "BLOQUEADO_POR_CREDITO"],
      [null, "RASCUNHO"],
    ]);
  });

  it("shows the salesperson code without a name when no active user has it", async () => {
    const { service } = setup();
    const { order: opened } = await service.openDraft(gerente, semVendedor.id);

    const order = await service.getOrder(gerente, opened.id);

    expect(order.vendedor).toEqual({
      codigoVendedor: "Vendedor Antigo",
      nome: null,
    });
  });

  it("lets finance read an order of any portfolio", async () => {
    const { service } = setup();
    const { order: opened } = await service.openDraft(patricia, c9001.id);

    const order = await service.getOrder(financeiro, opened.id);

    expect(order.id).toBe(opened.id);
  });

  it("answers not found for an order of another portfolio or an unknown id", async () => {
    const { service } = setup();
    const { order: opened } = await service.openDraft(patricia, c9001.id);

    await expect(service.getOrder(juliana, opened.id)).rejects.toBeInstanceOf(
      OrderNotFoundError,
    );
    await expect(
      service.getOrder(patricia, "5c3d2e1f-0a9b-4c8d-8e7f-6a5b4c3d9999"),
    ).rejects.toBeInstanceOf(OrderNotFoundError);
  });
});
