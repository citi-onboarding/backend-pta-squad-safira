import { describe, expect, it, vi } from "vitest";

import type { StatusPedido } from "../../shared/database/generated/enums.js";
import {
  ErpIndisponivelError,
  ErpRecusouError,
} from "../../shared/erp/erp-client.service.js";
import {
  erpCliente,
  FakeErpCreditReader,
} from "./orders-credit-test-doubles.js";
import {
  ERP_REFUSAL_MESSAGES,
  translateErpRefusal,
} from "./erp-refusal-messages.js";
import { OrdersService } from "./orders.service.js";
import {
  c9001,
  InMemoryOrdersRepository,
  p9001,
  patricia,
} from "./orders-test-doubles.js";

const started = new Date("2026-12-03T12:00:00.000Z");
const deadline = new Date("2026-12-03T12:02:00.000Z");
const unavailable = new ErpIndisponivelError(undefined, {
  tipo: "SEM_RESPOSTA",
});
const originalKey = "order-submission-test-key";

function setup() {
  const repository = new InMemoryOrdersRepository();
  const credit = new FakeErpCreditReader();
  credit.clientes.set(c9001.codigoErp, erpCliente(c9001.codigoErp));
  const prices = {
    codigo: p9001.codigoErp,
    descricao: p9001.descricao,
    categoria: "Eletrica",
    unidade: p9001.unidade,
    precoTabelaCentavos: p9001.precoTabelaCentavos,
    ativo: true,
    atualizadoEm: started.toISOString(),
  };
  const page = <T>(dados: T[]) => ({
    dados,
    pagina: 1,
    tamanho: 50,
    total: dados.length,
    totalPaginas: 1,
  });
  const erp = {
    getCliente: vi.fn(credit.getCliente.bind(credit)),
    listTitulos: vi.fn(credit.listTitulos.bind(credit)),
    listProdutos: vi.fn().mockResolvedValue(page([prices])),
    listPedidos: vi.fn().mockResolvedValue(page([])),
    criarPedido: vi.fn().mockRejectedValue(unavailable),
  };
  const service = new OrdersService(repository, () => started, erp);

  async function draft(status: StatusPedido = "RASCUNHO") {
    const id = repository.addOrder(c9001.id, patricia.id, "RASCUNHO");
    await service.setItems(patricia, id, {
      itens: [{ produtoId: p9001.id, quantidade: 1 }],
    });
    const stored = repository.orders.get(id);
    if (!stored) throw new Error("Draft was not stored.");
    Object.assign(stored, { status, chaveEnvio: originalKey });
    return {
      stored,
      send: (totalConfirmadoCentavos?: number) => {
        const target = service as OrdersService & {
          submitOrder: (
            user: typeof patricia,
            orderId: string,
            body: { totalConfirmadoCentavos?: number },
          ) => Promise<unknown>;
        };
        expect(typeof target.submitOrder).toBe("function");
        return target.submitOrder(
          patricia,
          id,
          totalConfirmadoCentavos === undefined
            ? {}
            : { totalConfirmadoCentavos },
        );
      },
      saved: () => repository.orders.get(id),
    };
  }

  return { credit, erp, prices, page, draft };
}

describe("order submission service", () => {
  it.each(["RASCUNHO", "BLOQUEADO_POR_CREDITO", "ERRO_DE_ENVIO"] as const)(
    "restores %s from the sending entry after an inactive customer",
    async (status) => {
      const { draft, credit, erp } = setup();
      const order = await draft(status);
      credit.clientes.delete(c9001.codigoErp);
      await expect(order.send()).rejects.toMatchObject({
        status: 422,
        extensions: {
          codigo: "CLIENTE_NAO_ATIVO",
          statusCliente: "NAO_ENCONTRADO",
        },
      });
      expect(order.saved()?.status).toBe(status);
      expect(order.saved()?.historico).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ de: status, para: "ENVIANDO" }),
          expect.objectContaining({ de: "ENVIANDO", para: status }),
        ]),
      );
      expect(erp.criarPedido).not.toHaveBeenCalled();
    },
  );

  it("leaves the credit block and its single history entry to BACK-07", async () => {
    const { draft, credit, erp } = setup();
    const order = await draft();
    credit.clientes.set(
      c9001.codigoErp,
      erpCliente(c9001.codigoErp, { limiteCreditoCentavos: 0 }),
    );
    await expect(order.send()).rejects.toMatchObject({
      status: 422,
      extensions: { codigo: "CREDITO_INSUFICIENTE" },
    });
    expect(order.saved()?.status).toBe("BLOQUEADO_POR_CREDITO");
    expect(
      order
        .saved()
        ?.historico.filter((entry) => entry.para === "BLOQUEADO_POR_CREDITO"),
    ).toHaveLength(1);
    expect(erp.criarPedido).not.toHaveBeenCalled();
  });

  it("rotates the key when a reconciled retry is blocked by credit", async () => {
    const { draft, credit, erp } = setup();
    const order = await draft("ERRO_DE_ENVIO");
    credit.clientes.set(
      c9001.codigoErp,
      erpCliente(c9001.codigoErp, { limiteCreditoCentavos: 0 }),
    );

    await expect(order.send()).rejects.toMatchObject({
      status: 422,
      extensions: { codigo: "CREDITO_INSUFICIENTE" },
    });
    expect(erp.listPedidos).toHaveBeenCalledBefore(erp.getCliente);
    expect(erp.criarPedido).not.toHaveBeenCalled();
    const stored = order.saved();
    expect(stored?.status).toBe("BLOQUEADO_POR_CREDITO");
    expect(
      stored?.historico.filter(({ para }) => para === "BLOQUEADO_POR_CREDITO"),
    ).toHaveLength(1);
    expect(stored?.chaveEnvio).not.toBe(originalKey);
  });

  it("rotates the key when a reconciled stale send restores its editable history status", async () => {
    const { draft, credit, erp } = setup();
    const order = await draft("ENVIANDO");
    order.stored.historico.push({
      de: "BLOQUEADO_POR_CREDITO",
      para: "ENVIANDO",
      usuario: order.stored.criadoPor,
      motivo: null,
      em: order.stored.atualizadoEm,
    });
    credit.clientes.delete(c9001.codigoErp);

    await expect(order.send()).rejects.toMatchObject({
      status: 422,
      extensions: { codigo: "CLIENTE_NAO_ATIVO" },
    });
    expect(erp.listPedidos).toHaveBeenCalledBefore(erp.getCliente);
    expect(order.saved()?.status).toBe("BLOQUEADO_POR_CREDITO");
    expect(order.saved()?.chaveEnvio).not.toBe(originalKey);
  });

  it("restores the draft when credit cannot be checked", async () => {
    const { draft, credit, erp } = setup();
    const order = await draft();
    credit.getClienteError = unavailable;
    await expect(order.send()).rejects.toMatchObject({
      status: 503,
      extensions: { codigo: "CREDITO_NAO_CONFERIDO" },
    });
    expect(order.saved()?.status).toBe("RASCUNHO");
    expect(erp.criarPedido).not.toHaveBeenCalled();
  });

  it("saves refreshed prices, restores the previous status and returns the conflict", async () => {
    const { draft, erp, prices, page } = setup();
    const order = await draft("BLOQUEADO_POR_CREDITO");
    erp.listProdutos.mockResolvedValue(
      page([{ ...prices, precoTabelaCentavos: 30_000 }]),
    );
    await expect(order.send()).rejects.toMatchObject({
      status: 409,
      extensions: { codigo: "PRECOS_MUDARAM", novoTotalCentavos: 30_000 },
    });
    expect(order.saved()).toMatchObject({
      status: "BLOQUEADO_POR_CREDITO",
      totalCentavos: 30_000,
    });
    expect(erp.criarPedido).not.toHaveBeenCalled();
  });

  it("uses the same key at most three times and passes one two-minute deadline to every ERP call", async () => {
    const { draft, erp } = setup();
    const order = await draft("ERRO_DE_ENVIO");
    await expect(order.send()).rejects.toMatchObject({
      status: 502,
      extensions: { codigo: "ERRO_DE_ENVIO" },
    });
    const options = expect.objectContaining({
      prazoFinal: deadline,
    }) as unknown;
    expect(erp.listPedidos).toHaveBeenCalledWith(expect.anything(), options);
    expect(erp.getCliente).toHaveBeenCalledWith(c9001.codigoErp, options);
    expect(erp.listTitulos).toHaveBeenCalledWith(expect.anything(), options);
    expect(erp.listProdutos).toHaveBeenCalledWith(expect.anything(), options);
    expect(erp.criarPedido).toHaveBeenCalledTimes(3);
    for (const call of erp.criarPedido.mock.calls) {
      expect(call).toEqual([expect.anything(), originalKey, options]);
    }
    expect(order.saved()?.status).toBe("ERRO_DE_ENVIO");
    expect(order.saved()?.historico.at(-1)?.motivo).toBe(
      "O ERP não confirmou o pedido após 3 tentativas.",
    );
  });

  it.each(["RASCUNHO", "ERRO_DE_ENVIO"] as const)(
    "rotates the key on a 422 refusal and returns an editable draft from %s",
    async (status) => {
      const { draft, erp } = setup();
      const order = await draft(status);
      erp.criarPedido.mockRejectedValueOnce(
        new ErpRecusouError(422, undefined),
      );
      await expect(order.send()).rejects.toMatchObject({
        status: 422,
        extensions: { codigo: "ERP_RECUSOU" },
      });
      expect(order.saved()).toMatchObject({ status: "RASCUNHO" });
      expect(Reflect.get(order.saved() ?? {}, "chaveEnvio")).not.toBe(
        originalKey,
      );
      if (status === "ERRO_DE_ENVIO") {
        expect(erp.listPedidos).toHaveBeenCalledBefore(erp.criarPedido);
      }
    },
  );
});

describe("ERP refusal messages", () => {
  it("translates a quantity refusal and retains the product name's case", () => {
    expect(ERP_REFUSAL_MESSAGES.quantityLimit.message.test("maximum")).toBe(
      true,
    );
    expect(
      translateErpRefusal(
        [
          {
            campo: "itens[0].quantidade",
            mensagem: "Quantity for P9001 exceeds maximum per order.",
          },
        ],
        { P9001: "Cabo Flexível" },
      ),
    ).toBe("a quantidade de Cabo Flexível passa do máximo aceito por pedido");
  });
});
