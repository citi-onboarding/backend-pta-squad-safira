import { describe, expect, it, vi } from "vitest";

import type { StatusPedido } from "../../shared/database/generated/enums.js";
import {
  ErpIndisponivelError,
  ErpLimiteDeUsoError,
  ErpRecusouError,
} from "../../shared/erp/erp-client.service.js";
import { HttpProblem } from "../../shared/http/problem.js";
import {
  erpCliente,
  FakeErpCreditReader,
} from "./orders-credit-test-doubles.js";
import {
  ERP_REFUSAL_MESSAGES,
  translateErpRefusal,
} from "./erp-refusal-messages.js";
import {
  MOTIVO_ENVIO_ANTERIOR_NAO_CONFIRMADO,
  OrdersService,
} from "./orders.service.js";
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

function setup(clock: () => Date = () => started) {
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
  // Records the waits between create attempts instead of sleeping.
  const wait = vi.fn((_ms: number) => Promise.resolve());
  const service = new OrdersService(repository, clock, erp, undefined, wait);

  async function draft(
    status: StatusPedido = "RASCUNHO",
    { empty = false }: { empty?: boolean } = {},
  ) {
    const id = repository.addOrder(c9001.id, patricia.id, "RASCUNHO");
    await service.setItems(patricia, id, {
      itens: empty ? [] : [{ produtoId: p9001.id, quantidade: 1 }],
    });
    const stored = repository.orders.get(id);
    if (!stored) throw new Error("Draft was not stored.");
    Object.assign(stored, { status, chaveEnvio: originalKey });
    const savedTotal = stored.totalCentavos;
    return {
      stored,
      // The confirmed total defaults to the saved one, as the screen sends it.
      send: (totalConfirmadoCentavos: number = savedTotal) =>
        service.submitOrder(patricia, id, { totalConfirmadoCentavos }),
      saved: () => repository.orders.get(id),
    };
  }

  return { credit, erp, prices, page, draft, repository, service, wait };
}

const expiredTerm = { inicio: "2025-01-01", fim: "2026-12-02" };
const contractRefusal = {
  status: 422,
  type: "https://distrilux.dev/problems/order-contract-expired",
  message:
    "The customer contract has expired. Renew the contract before submitting the order.",
  extensions: {
    codigo: "CONTRATO_VENCIDO",
    contratoVencidoEm: expiredTerm.fim,
  },
};

describe("expired contract submission", () => {
  it.each(["RASCUNHO", "BLOQUEADO_POR_CREDITO"] as const)(
    "restores %s after contract expiry before checking credit",
    async (status) => {
      const { draft, credit, erp, repository } = setup();
      repository.contracts.set(c9001.id, [expiredTerm]);
      credit.clientes.set(
        c9001.codigoErp,
        erpCliente(c9001.codigoErp, { limiteCreditoCentavos: 0 }),
      );
      const order = await draft(status);
      const entries = order.stored.historico.length;
      await expect(order.send()).rejects.toMatchObject(contractRefusal);
      expect(order.saved()?.status).toBe(status);
      expect(order.saved()?.historico.slice(entries)).toMatchObject([
        { de: status, para: "ENVIANDO" },
        { de: "ENVIANDO", para: status },
      ]);
      expect(erp.listTitulos).not.toHaveBeenCalled();
      expect(erp.criarPedido).not.toHaveBeenCalled();
    },
  );

  it("reports an inactive customer before contract expiry", async () => {
    const { draft, repository, credit, erp } = setup();
    repository.contracts.set(c9001.id, [expiredTerm]);
    credit.clientes.delete(c9001.codigoErp);
    const order = await draft();
    await expect(order.send()).rejects.toMatchObject({
      status: 422,
      extensions: { codigo: "CLIENTE_NAO_ATIVO" },
    });
    expect(erp.criarPedido).not.toHaveBeenCalled();
  });

  it("sends the same draft once a future renewal has been registered", async () => {
    const { draft, erp, repository } = setup();
    repository.contracts.set(c9001.id, [expiredTerm]);
    const order = await draft();
    await expect(order.send()).rejects.toMatchObject(contractRefusal);
    repository.contracts.set(c9001.id, [
      expiredTerm,
      { inicio: "2027-01-01", fim: "2027-12-31" },
    ]);
    erp.criarPedido.mockResolvedValueOnce(erpOrderFor(order.stored));
    await expect(order.send()).resolves.toMatchObject({
      status: "ENVIADO_AO_ERP",
      cliente: { contratoVencidoEm: null },
    });
    expect(erp.criarPedido).toHaveBeenCalledTimes(1);
  });
});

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

  // An earlier attempt got no answer, so the ERP may hold the order under the
  // original key and refuse the repeat (ADR-0007, unverified assumption): a new
  // key would duplicate it (Bia's review of PR #40, 2026-12-05).
  it("keeps ERRO_DE_ENVIO and the original key on a 422 refusal after an unanswered attempt", async () => {
    const { draft, erp, service } = setup();
    const order = await draft();
    erp.criarPedido
      .mockRejectedValueOnce(unavailable)
      .mockRejectedValueOnce(new ErpRecusouError(422, undefined));

    await expect(order.send()).rejects.toMatchObject({
      status: 422,
      extensions: { codigo: "ERP_RECUSOU" },
    });
    expect(erp.criarPedido).toHaveBeenCalledTimes(2);
    const stored = order.saved();
    expect(stored?.status).toBe("ERRO_DE_ENVIO");
    expect(stored?.chaveEnvio).toBe(originalKey);
    expect(stored?.historico.at(-1)).toMatchObject({
      de: "ENVIANDO",
      para: "ERRO_DE_ENVIO",
      motivo:
        "O ERP recusou o pedido; o envio anterior não pôde ser confirmado no ERP.",
    });
    await expect(
      service.setItems(patricia, order.stored.id, {
        itens: [{ produtoId: p9001.id, quantidade: 2 }],
      }),
    ).rejects.toMatchObject({ codigo: "STATUS_NAO_EDITAVEL" });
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

// The ERP order the portal would find or create for this draft.
function erpOrderFor(stored: {
  id: string;
  totalCentavos: number;
  itens: {
    codigoErp: string;
    descricao: string;
    quantidade: number;
    precoUnitarioCentavos: number;
    subtotalCentavos: number;
  }[];
}) {
  return {
    numero: 1001,
    status: "RECEBIDO" as const,
    cliente: c9001.codigoErp,
    itens: stored.itens.map((item) => ({
      produto: item.codigoErp,
      descricao: item.descricao,
      quantidade: item.quantidade,
      precoUnitarioCentavos: item.precoUnitarioCentavos,
      subtotalCentavos: item.subtotalCentavos,
    })),
    valorTotalCentavos: stored.totalCentavos,
    referenciaPortal: stored.id,
    criadoEm: started.toISOString(),
  };
}

const noErpCalls = (erp: ReturnType<typeof setup>["erp"]) => {
  for (const call of [
    erp.listPedidos,
    erp.getCliente,
    erp.listTitulos,
    erp.listProdutos,
    erp.criarPedido,
  ]) {
    expect(call).not.toHaveBeenCalled();
  }
};

describe("order submission: status resolution (PM decision, 2026-12-03)", () => {
  it.each(["AGUARDANDO_FINANCEIRO", "APROVADO", "RECUSADO"] as const)(
    "answers ENVIO_NAO_PERMITIDO for %s without touching the order",
    async (status) => {
      const { draft, erp } = setup();
      const order = await draft(status);
      const history = order.saved()?.historico.length;

      await expect(order.send()).rejects.toMatchObject({
        status: 409,
        extensions: { codigo: "ENVIO_NAO_PERMITIDO", statusPedido: status },
      });
      expect(order.saved()?.status).toBe(status);
      expect(order.saved()?.historico).toHaveLength(history ?? -1);
      noErpCalls(erp);
    },
  );

  it("answers JA_EM_ENVIO only for a send in progress", async () => {
    const { draft, erp } = setup();
    const order = await draft("ENVIANDO");
    // A send in progress: locked now, not stale.
    Object.assign(order.stored, { atualizadoEm: started });

    await expect(order.send()).rejects.toMatchObject({
      status: 409,
      extensions: { codigo: "JA_EM_ENVIO", statusPedido: "ENVIANDO" },
    });
    noErpCalls(erp);
  });

  it("returns a sent order without the price check, even with a stale confirmed total", async () => {
    const { draft, erp } = setup();
    const order = await draft("ENVIADO_AO_ERP");
    Object.assign(order.stored, { numeroErp: "1001" });

    await expect(order.send(1)).resolves.toMatchObject({
      status: "ENVIADO_AO_ERP",
      numeroErp: "1001",
    });
    noErpCalls(erp);
  });
});

describe("order submission: order without items (422)", () => {
  it.each(["RASCUNHO", "BLOQUEADO_POR_CREDITO", "ERRO_DE_ENVIO"] as const)(
    "answers PEDIDO_SEM_ITENS for %s before the lock, keeping the status",
    async (status) => {
      const { draft, erp } = setup();
      const order = await draft(status, { empty: true });
      const history = order.saved()?.historico.length;

      const error: unknown = await order
        .send(0)
        .catch((caught: unknown) => caught);
      expect(error).toMatchObject({
        status: 422,
        extensions: { codigo: "PEDIDO_SEM_ITENS" },
      });
      expect(Object.keys((error as { extensions: object }).extensions)).toEqual(
        ["codigo"],
      );
      expect(order.saved()?.status).toBe(status);
      expect(order.saved()?.historico).toHaveLength(history ?? -1);
      expect(order.saved()?.chaveEnvio).toBe(originalKey);
      noErpCalls(erp);
    },
  );

  it("still returns 200 for a sent order without items", async () => {
    const { draft, erp } = setup();
    const order = await draft("ENVIADO_AO_ERP", { empty: true });
    Object.assign(order.stored, { numeroErp: "1001" });

    await expect(order.send(0)).resolves.toMatchObject({
      status: "ENVIADO_AO_ERP",
    });
    noErpCalls(erp);
  });

  it("still answers JA_EM_ENVIO for a send in progress without items", async () => {
    const { draft } = setup();
    const order = await draft("ENVIANDO", { empty: true });
    Object.assign(order.stored, { atualizadoEm: started });

    await expect(order.send(0)).rejects.toMatchObject({
      status: 409,
      extensions: { codigo: "JA_EM_ENVIO", statusPedido: "ENVIANDO" },
    });
  });

  it.each(["AGUARDANDO_FINANCEIRO", "APROVADO", "RECUSADO"] as const)(
    "still answers ENVIO_NAO_PERMITIDO for %s without items",
    async (status) => {
      const { draft } = setup();
      const order = await draft(status, { empty: true });

      await expect(order.send(0)).rejects.toMatchObject({
        status: 409,
        extensions: { codigo: "ENVIO_NAO_PERMITIDO", statusPedido: status },
      });
    },
  );
});

describe("order submission: price phase", () => {
  it("checks reconciliation, then credit on the saved total, then prices, then creates", async () => {
    const { draft, erp } = setup();
    const order = await draft("ERRO_DE_ENVIO");
    erp.criarPedido.mockResolvedValueOnce(erpOrderFor(order.stored));

    await expect(order.send()).resolves.toMatchObject({
      status: "ENVIADO_AO_ERP",
    });
    expect(erp.listPedidos).toHaveBeenCalledBefore(erp.getCliente);
    expect(erp.listTitulos).toHaveBeenCalledBefore(erp.listProdutos);
    expect(erp.listProdutos).toHaveBeenCalledBefore(erp.criarPedido);
  });

  it.each(["RASCUNHO", "BLOQUEADO_POR_CREDITO"] as const)(
    "answers PRECOS_NAO_CONFERIDOS when the price read fails and restores %s",
    async (status) => {
      const { draft, erp } = setup();
      const order = await draft(status);
      erp.listProdutos.mockRejectedValue(unavailable);

      const error: unknown = await order
        .send()
        .catch((caught: unknown) => caught);
      expect(error).toMatchObject({
        status: 503,
        extensions: { codigo: "PRECOS_NAO_CONFERIDOS" },
      });
      expect(Object.keys((error as { extensions: object }).extensions)).toEqual(
        ["codigo"],
      );
      expect(order.saved()?.status).toBe(status);
      expect(erp.criarPedido).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["missing", (prices: object) => [{ ...prices, codigo: "OTHER" }]],
    ["inactive", (prices: object) => [{ ...prices, ativo: false }]],
  ] as const)(
    "answers PRODUTO_INDISPONIVEL for a %s product and restores the draft",
    async (_case, catalog) => {
      const { draft, erp, prices, page } = setup();
      const order = await draft("BLOQUEADO_POR_CREDITO");
      erp.listProdutos.mockResolvedValue(
        page(catalog(prices) as (typeof prices)[]),
      );

      await expect(order.send()).rejects.toMatchObject({
        status: 422,
        extensions: {
          codigo: "PRODUTO_INDISPONIVEL",
          produtos: [{ produto: p9001.codigoErp, descricao: p9001.descricao }],
        },
      });
      expect(order.saved()?.status).toBe("BLOQUEADO_POR_CREDITO");
      expect(order.saved()?.chaveEnvio).toBe(originalKey);
      expect(erp.criarPedido).not.toHaveBeenCalled();
    },
  );

  it("moves an ERRO_DE_ENVIO order with an unavailable product to RASCUNHO with a new key", async () => {
    const { draft, erp, prices, page } = setup();
    const order = await draft("ERRO_DE_ENVIO");
    erp.listProdutos.mockResolvedValue(page([{ ...prices, ativo: false }]));

    await expect(order.send()).rejects.toMatchObject({
      status: 422,
      extensions: { codigo: "PRODUTO_INDISPONIVEL" },
    });
    expect(order.saved()?.status).toBe("RASCUNHO");
    expect(order.saved()?.chaveEnvio).not.toBe(originalKey);
    expect(erp.criarPedido).not.toHaveBeenCalled();
  });

  it("keeps ERRO_DE_ENVIO and its key on other pre-create outcomes", async () => {
    const { draft, erp } = setup();
    const order = await draft("ERRO_DE_ENVIO");
    erp.listProdutos.mockRejectedValue(unavailable);

    await expect(order.send()).rejects.toMatchObject({
      extensions: { codigo: "PRECOS_NAO_CONFERIDOS" },
    });
    expect(order.saved()?.status).toBe("ERRO_DE_ENVIO");
    expect(order.saved()?.chaveEnvio).toBe(originalKey);
  });

  it("answers PRECOS_MUDARAM with an empty list when only the confirmed total is stale", async () => {
    const { draft, erp } = setup();
    const order = await draft();
    const saved = order.stored.totalCentavos;

    await expect(order.send(saved + 1)).rejects.toMatchObject({
      status: 409,
      extensions: {
        codigo: "PRECOS_MUDARAM",
        itens: [],
        totalAnteriorCentavos: saved + 1,
        novoTotalCentavos: saved,
      },
    });
    expect(order.saved()?.totalCentavos).toBe(saved);
    expect(erp.criarPedido).not.toHaveBeenCalled();
  });

  it("sends when the confirmed total matches the new prices", async () => {
    const { draft, erp, prices, page } = setup();
    const order = await draft();
    erp.listProdutos.mockResolvedValue(
      page([{ ...prices, precoTabelaCentavos: 30_000 }]),
    );
    erp.criarPedido.mockImplementationOnce(() =>
      Promise.resolve(
        erpOrderFor({
          ...order.stored,
          totalCentavos: 30_000,
          itens: order.stored.itens.map((item) => ({
            ...item,
            precoUnitarioCentavos: 30_000,
            subtotalCentavos: 30_000,
          })),
        }),
      ),
    );

    await expect(order.send(30_000)).resolves.toMatchObject({
      status: "ENVIADO_AO_ERP",
      totalCentavos: 30_000,
    });
  });

  it("returns a reconciled order without the price check", async () => {
    const { draft, erp, page } = setup();
    const order = await draft("ERRO_DE_ENVIO");
    erp.listPedidos.mockResolvedValue(page([erpOrderFor(order.stored)]));

    await expect(order.send(1)).resolves.toMatchObject({
      status: "ENVIADO_AO_ERP",
    });
    expect(erp.listProdutos).not.toHaveBeenCalled();
    expect(erp.criarPedido).not.toHaveBeenCalled();
  });
});

describe("order submission: reconciliation scan outcome", () => {
  // Serves `totalPaginas` order pages; `match` lands on page `foundOn`.
  function paginate(
    erp: ReturnType<typeof setup>["erp"],
    totalPaginas: number,
    foundOn?: { pagina: number; match: unknown },
  ) {
    erp.listPedidos.mockImplementation(({ pagina }: { pagina: number }) =>
      Promise.resolve({
        dados: foundOn?.pagina === pagina ? [foundOn.match] : [],
        pagina,
        tamanho: 50,
        total: foundOn ? 1 : 0,
        totalPaginas,
      }),
    );
  }

  function blockCredit(credit: ReturnType<typeof setup>["credit"]) {
    credit.clientes.set(
      c9001.codigoErp,
      erpCliente(c9001.codigoErp, { limiteCreditoCentavos: 0 }),
    );
  }

  it("keeps the key when the scan stops at page 5 and the order is on page 6", async () => {
    const { draft, credit, erp } = setup();
    const order = await draft("ERRO_DE_ENVIO");
    paginate(erp, 6, { pagina: 6, match: erpOrderFor(order.stored) });
    blockCredit(credit);

    await expect(order.send()).rejects.toMatchObject({
      extensions: { codigo: "CREDITO_INSUFICIENTE" },
    });
    expect(erp.listPedidos).toHaveBeenCalledTimes(5);
    expect(erp.criarPedido).not.toHaveBeenCalled();
    expect(order.saved()?.chaveEnvio).toBe(originalKey);
  });

  it("keeps ERRO_DE_ENVIO and locked items when credit blocks after an inconclusive scan", async () => {
    const { draft, credit, erp, service } = setup();
    const order = await draft("ERRO_DE_ENVIO");
    paginate(erp, 6, { pagina: 6, match: erpOrderFor(order.stored) });
    blockCredit(credit);

    await expect(order.send()).rejects.toMatchObject({
      status: 422,
      extensions: {
        codigo: "CREDITO_INSUFICIENTE",
        totalCentavos: order.stored.totalCentavos,
        excedenteCentavos: order.stored.totalCentavos,
      },
    });
    expect(erp.criarPedido).not.toHaveBeenCalled();
    const stored = order.saved();
    expect(stored?.status).toBe("ERRO_DE_ENVIO");
    expect(stored?.chaveEnvio).toBe(originalKey);
    expect(
      stored?.historico.filter(({ para }) => para === "BLOQUEADO_POR_CREDITO"),
    ).toHaveLength(0);
    expect(stored?.historico.at(-1)).toMatchObject({
      de: "ENVIANDO",
      para: "ERRO_DE_ENVIO",
      motivo: MOTIVO_ENVIO_ANTERIOR_NAO_CONFIRMADO,
    });

    const itens = stored?.itens;
    await expect(
      service.setItems(patricia, order.stored.id, {
        itens: [{ produtoId: p9001.id, quantidade: 2 }],
      }),
    ).rejects.toMatchObject({ codigo: "STATUS_NAO_EDITAVEL" });
    expect(order.saved()?.itens).toEqual(itens);
  });

  it("moves an unavailable product to RASCUNHO with a new key after a complete scan", async () => {
    const { draft, erp, prices, page } = setup();
    const order = await draft("ERRO_DE_ENVIO");
    paginate(erp, 3);
    erp.listProdutos.mockResolvedValue(page([{ ...prices, ativo: false }]));

    await expect(order.send()).rejects.toMatchObject({
      status: 422,
      extensions: { codigo: "PRODUTO_INDISPONIVEL" },
    });
    expect(order.saved()?.status).toBe("RASCUNHO");
    expect(order.saved()?.chaveEnvio).not.toBe(originalKey);
  });

  it("moves an expired contract order from ERRO_DE_ENVIO to RASCUNHO with a new key after a complete scan", async () => {
    const { draft, erp, repository, service } = setup();
    repository.contracts.set(c9001.id, [expiredTerm]);
    const order = await draft("ERRO_DE_ENVIO");
    const entries = order.stored.historico.length;
    paginate(erp, 3);

    await expect(order.send()).rejects.toMatchObject(contractRefusal);
    expect(erp.criarPedido).not.toHaveBeenCalled();
    const stored = order.saved();
    expect(stored?.status).toBe("RASCUNHO");
    expect(stored?.chaveEnvio).not.toBe(originalKey);
    expect(stored?.historico.slice(entries)).toMatchObject([
      { de: "ERRO_DE_ENVIO", para: "ENVIANDO" },
      { de: "ENVIANDO", para: "RASCUNHO" },
    ]);
    await expect(
      service.setItems(patricia, order.stored.id, {
        itens: [{ produtoId: p9001.id, quantidade: 2 }],
      }),
    ).resolves.toMatchObject({ status: "RASCUNHO" });
  });

  it("keeps ERRO_DE_ENVIO, the key, and locked items for an unavailable product after an inconclusive scan", async () => {
    const { draft, erp, prices, page, service } = setup();
    const order = await draft("ERRO_DE_ENVIO");
    paginate(erp, 6);
    erp.listProdutos.mockResolvedValue(page([{ ...prices, ativo: false }]));

    await expect(order.send()).rejects.toMatchObject({
      status: 422,
      extensions: {
        codigo: "PRODUTO_INDISPONIVEL",
        produtos: [{ produto: p9001.codigoErp, descricao: p9001.descricao }],
      },
    });
    expect(erp.criarPedido).not.toHaveBeenCalled();
    const stored = order.saved();
    expect(stored?.status).toBe("ERRO_DE_ENVIO");
    expect(stored?.chaveEnvio).toBe(originalKey);
    expect(stored?.historico.at(-1)).toMatchObject({
      de: "ENVIANDO",
      para: "ERRO_DE_ENVIO",
      motivo:
        "Produto indisponível no ERP; o envio anterior não pôde ser confirmado no ERP.",
    });

    const itens = stored?.itens;
    await expect(
      service.setItems(patricia, order.stored.id, {
        itens: [{ produtoId: p9001.id, quantidade: 2 }],
      }),
    ).rejects.toMatchObject({ codigo: "STATUS_NAO_EDITAVEL" });
    expect(order.saved()?.itens).toEqual(itens);
  });

  it("writes the inconclusive reasons as sentences", () => {
    expect(MOTIVO_ENVIO_ANTERIOR_NAO_CONFIRMADO).toMatch(/^\p{Lu}.*\.$/u);
  });

  it("sends with the original key when the scan is inconclusive and credit passes", async () => {
    const { draft, erp } = setup();
    const order = await draft("ERRO_DE_ENVIO");
    paginate(erp, 6, { pagina: 6, match: erpOrderFor(order.stored) });

    await expect(order.send()).rejects.toMatchObject({ status: 502 });
    expect(erp.listPedidos).toHaveBeenCalledTimes(5);
    expect(erp.criarPedido).toHaveBeenCalled();
    for (const call of erp.criarPedido.mock.calls)
      expect(call[1]).toBe(originalKey);
    expect(order.saved()?.chaveEnvio).toBe(originalKey);
  });

  // Only a complete scan proves the ERP never received the order; after an
  // inconclusive one the ERP may refuse the repeat of an order it already holds
  // (ADR-0007, unverified assumption; Bia's review of PR #40, 2026-12-05).
  it("keeps ERRO_DE_ENVIO, the key, and locked items on a 422 refusal after an inconclusive scan", async () => {
    const { draft, erp, service } = setup();
    const order = await draft("ERRO_DE_ENVIO");
    paginate(erp, 6);
    erp.criarPedido.mockRejectedValueOnce(new ErpRecusouError(422, undefined));

    await expect(order.send()).rejects.toMatchObject({
      status: 422,
      extensions: { codigo: "ERP_RECUSOU" },
    });
    expect(erp.criarPedido).toHaveBeenCalledTimes(1);
    const stored = order.saved();
    expect(stored?.status).toBe("ERRO_DE_ENVIO");
    expect(stored?.chaveEnvio).toBe(originalKey);
    expect(stored?.historico.at(-1)).toMatchObject({
      de: "ENVIANDO",
      para: "ERRO_DE_ENVIO",
      motivo:
        "O ERP recusou o pedido; o envio anterior não pôde ser confirmado no ERP.",
    });

    const itens = stored?.itens;
    await expect(
      service.setItems(patricia, order.stored.id, {
        itens: [{ produtoId: p9001.id, quantidade: 2 }],
      }),
    ).rejects.toMatchObject({ codigo: "STATUS_NAO_EDITAVEL" });
    expect(order.saved()?.itens).toEqual(itens);
  });

  it.each([
    ["no pages", 0],
    ["a single empty page", 1],
  ])(
    "treats %s as a complete scan and rotates the key",
    async (_label, totalPaginas) => {
      const { draft, credit, erp } = setup();
      const order = await draft("ERRO_DE_ENVIO");
      paginate(erp, totalPaginas);
      blockCredit(credit);

      await expect(order.send()).rejects.toMatchObject({
        extensions: { codigo: "CREDITO_INSUFICIENTE" },
      });
      expect(erp.listPedidos).toHaveBeenCalledTimes(1);
      expect(order.saved()?.chaveEnvio).not.toBe(originalKey);
    },
  );

  it("rotates the key after a complete scan without a match", async () => {
    const { draft, credit, erp } = setup();
    const order = await draft("ERRO_DE_ENVIO");
    paginate(erp, 3);
    blockCredit(credit);

    await expect(order.send()).rejects.toMatchObject({
      extensions: { codigo: "CREDITO_INSUFICIENTE" },
    });
    expect(erp.listPedidos).toHaveBeenCalledTimes(3);
    expect(order.saved()?.chaveEnvio).not.toBe(originalKey);
  });

  it("completes the order found on a later page without sending again", async () => {
    const { draft, erp } = setup();
    const order = await draft("ERRO_DE_ENVIO");
    paginate(erp, 5, { pagina: 4, match: erpOrderFor(order.stored) });

    await expect(order.send()).resolves.toMatchObject({
      status: "ENVIADO_AO_ERP",
    });
    expect(erp.criarPedido).not.toHaveBeenCalled();
    expect(order.saved()?.chaveEnvio).toBe(originalKey);
  });

  // A stale ENVIANDO taken over from RASCUNHO: the history would restore an
  // editable status, but after an inconclusive scan the ERP may already hold
  // the order under the original key, so every pre-create outcome must leave
  // it in ERRO_DE_ENVIO with that key and its items locked.
  describe.each([
    {
      path: "an expired contract",
      arrange: ({ repository }: ReturnType<typeof setup>) => {
        repository.contracts.set(c9001.id, [expiredTerm]);
      },
      answer: contractRefusal,
      motivo:
        "Contrato vencido; o envio anterior não pôde ser confirmado no ERP.",
    },
    {
      path: "an inactive customer",
      arrange: ({ credit }: ReturnType<typeof setup>) => {
        credit.clientes.delete(c9001.codigoErp);
      },
      answer: {
        status: 422,
        extensions: {
          codigo: "CLIENTE_NAO_ATIVO",
          statusCliente: "NAO_ENCONTRADO",
        },
      },
      motivo:
        "Cliente não ativo no ERP; o envio anterior não pôde ser confirmado no ERP.",
    },
    {
      path: "insufficient credit",
      arrange: ({ credit }: ReturnType<typeof setup>) => {
        blockCredit(credit);
      },
      answer: { status: 422, extensions: { codigo: "CREDITO_INSUFICIENTE" } },
      motivo:
        "Total acima do limite disponível; o envio anterior não pôde ser confirmado no ERP.",
    },
    {
      path: "changed prices",
      arrange: ({ erp, prices, page }: ReturnType<typeof setup>) => {
        erp.listProdutos.mockResolvedValue(
          page([{ ...prices, precoTabelaCentavos: 30_000 }]),
        );
      },
      answer: {
        status: 409,
        extensions: { codigo: "PRECOS_MUDARAM", novoTotalCentavos: 30_000 },
      },
      motivo:
        "Preços mudaram no ERP; o envio anterior não pôde ser confirmado no ERP.",
    },
    {
      path: "an unavailable product",
      arrange: ({ erp, prices, page }: ReturnType<typeof setup>) => {
        erp.listProdutos.mockResolvedValue(page([{ ...prices, ativo: false }]));
      },
      answer: {
        status: 422,
        extensions: {
          codigo: "PRODUTO_INDISPONIVEL",
          produtos: [{ produto: p9001.codigoErp, descricao: p9001.descricao }],
        },
      },
      motivo:
        "Produto indisponível no ERP; o envio anterior não pôde ser confirmado no ERP.",
    },
    {
      path: "an ERP outage during the credit check",
      arrange: ({ credit }: ReturnType<typeof setup>) => {
        credit.getClienteError = unavailable;
      },
      answer: { status: 503, extensions: { codigo: "CREDITO_NAO_CONFERIDO" } },
      motivo:
        "Não foi possível conferir o ERP; o envio anterior não pôde ser confirmado no ERP.",
    },
    {
      path: "an ERP outage while reading prices",
      arrange: ({ erp }: ReturnType<typeof setup>) => {
        erp.listProdutos.mockRejectedValue(unavailable);
      },
      answer: { status: 503, extensions: { codigo: "PRECOS_NAO_CONFERIDOS" } },
      motivo:
        "Não foi possível conferir o ERP; o envio anterior não pôde ser confirmado no ERP.",
    },
  ])(
    "a stale send from RASCUNHO after an inconclusive scan and $path",
    ({ arrange, answer, motivo }) => {
      it("keeps ERRO_DE_ENVIO, the original key, and locked items, with the same answer", async () => {
        const context = setup();
        const { draft, erp, service } = context;
        const order = await staleSendFrom(draft, "RASCUNHO");
        paginate(erp, 6);
        arrange(context);

        await expect(order.send()).rejects.toMatchObject(answer);
        expectLockedAfterInconclusiveScan(order, erp, motivo);
        await expectItemsLocked(service, order);
      });
    },
  );

  it("keeps ERRO_DE_ENVIO, the original key, and locked items when an internal error follows an inconclusive scan from RASCUNHO, and still answers 500", async () => {
    const { draft, erp, repository, service } = setup();
    const order = await staleSendFrom(draft, "RASCUNHO");
    paginate(erp, 6);
    const failure = new Error("connection terminated");
    vi.spyOn(repository, "findUnbilledOrderCandidates").mockRejectedValueOnce(
      failure,
    );

    const outcome = order.send();
    await expect(outcome).rejects.toBe(failure);
    await expect(outcome).rejects.not.toBeInstanceOf(HttpProblem);
    expectLockedAfterInconclusiveScan(
      order,
      erp,
      "Falha interna antes do envio ao ERP; o envio anterior não pôde ser confirmado no ERP.",
    );
    await expectItemsLocked(service, order);
  });

  describe("a scan that does not finish is inconclusive (follow-up on PR #40, 2026-12-04)", () => {
    // Page 1 answers with more pages to read; page 2 rejects mid-scan.
    function failOnSecondPage(
      erp: ReturnType<typeof setup>["erp"],
      failure: Error,
    ) {
      erp.listPedidos.mockImplementation(({ pagina }: { pagina: number }) =>
        pagina === 2
          ? Promise.reject(failure)
          : Promise.resolve({
              dados: [],
              pagina,
              tamanho: 50,
              total: 0,
              totalPaginas: 6,
            }),
      );
    }

    function expectLockedAfterUnfinishedScan(
      order: Draft,
      erp: ReturnType<typeof setup>["erp"],
      motivo: string,
    ) {
      expect(erp.listPedidos).toHaveBeenCalledTimes(2);
      expect(erp.criarPedido).not.toHaveBeenCalled();
      const stored = order.saved();
      expect(stored?.status).toBe("ERRO_DE_ENVIO");
      expect(stored?.chaveEnvio).toBe(originalKey);
      expect(stored?.historico.at(-1)).toMatchObject({
        de: "ENVIANDO",
        para: "ERRO_DE_ENVIO",
        motivo,
      });
    }

    it("keeps ERRO_DE_ENVIO, the original key, and locked items when the ERP is unavailable mid-scan for a stale send from RASCUNHO, and answers 503", async () => {
      const { draft, erp, service } = setup();
      const order = await staleSendFrom(draft, "RASCUNHO");
      failOnSecondPage(erp, unavailable);

      await expect(order.send()).rejects.toMatchObject({
        status: 503,
        extensions: { codigo: "CREDITO_NAO_CONFERIDO" },
      });
      expectLockedAfterUnfinishedScan(
        order,
        erp,
        "Não foi possível conferir o ERP; o envio anterior não pôde ser confirmado no ERP.",
      );
      await expectItemsLocked(service, order);
    });

    it("keeps ERRO_DE_ENVIO, the original key, and locked items when an internal error interrupts the scan for a stale send from RASCUNHO, and answers 500", async () => {
      const { draft, erp, service } = setup();
      const order = await staleSendFrom(draft, "RASCUNHO");
      const failure = new Error("unexpected scan failure");
      failOnSecondPage(erp, failure);

      const outcome = order.send();
      await expect(outcome).rejects.toBe(failure);
      await expect(outcome).rejects.not.toBeInstanceOf(HttpProblem);
      expectLockedAfterUnfinishedScan(
        order,
        erp,
        "Falha interna antes do envio ao ERP; o envio anterior não pôde ser confirmado no ERP.",
      );
      await expectItemsLocked(service, order);
    });
  });

  it("accepts a new submission with the new total from ERRO_DE_ENVIO after changed prices and an inconclusive scan", async () => {
    const { draft, erp, prices, page } = setup();
    const order = await staleSendFrom(draft, "RASCUNHO");
    paginate(erp, 6);
    erp.listProdutos.mockResolvedValue(
      page([{ ...prices, precoTabelaCentavos: 30_000 }]),
    );
    await expect(order.send()).rejects.toMatchObject({
      extensions: { codigo: "PRECOS_MUDARAM", novoTotalCentavos: 30_000 },
    });
    expect(order.saved()?.status).toBe("ERRO_DE_ENVIO");

    const repriced = order.saved();
    if (!repriced) throw new Error("Order was not stored.");
    erp.criarPedido.mockResolvedValue(erpOrderFor(repriced));

    await expect(order.send(30_000)).resolves.toMatchObject({
      status: "ENVIADO_AO_ERP",
      totalCentavos: 30_000,
    });
    expect(erp.criarPedido).toHaveBeenCalledTimes(1);
    expect(erp.criarPedido.mock.calls[0]?.[1]).toBe(originalKey);
    expect(order.saved()?.chaveEnvio).toBe(originalKey);
  });
});

type Draft = Awaited<ReturnType<ReturnType<typeof setup>["draft"]>>;

// A stale ENVIANDO whose sending entry came from `from`.
async function staleSendFrom(
  draft: ReturnType<typeof setup>["draft"],
  from: StatusPedido,
): Promise<Draft> {
  const order = await draft("ENVIANDO");
  order.stored.historico.push({
    de: from,
    para: "ENVIANDO",
    usuario: order.stored.criadoPor,
    motivo: null,
    em: order.stored.atualizadoEm,
  });
  return order;
}

function expectLockedAfterInconclusiveScan(
  order: Draft,
  erp: ReturnType<typeof setup>["erp"],
  motivo: string,
) {
  expect(erp.listPedidos).toHaveBeenCalledTimes(5);
  expect(erp.criarPedido).not.toHaveBeenCalled();
  const stored = order.saved();
  expect(stored?.status).toBe("ERRO_DE_ENVIO");
  expect(stored?.chaveEnvio).toBe(originalKey);
  expect(
    stored?.historico.filter(({ para }) => para === "BLOQUEADO_POR_CREDITO"),
  ).toHaveLength(0);
  expect(stored?.historico.at(-1)).toMatchObject({
    de: "ENVIANDO",
    para: "ERRO_DE_ENVIO",
    motivo,
  });
}

async function expectItemsLocked(service: OrdersService, order: Draft) {
  const itens = order.saved()?.itens;
  await expect(
    service.setItems(patricia, order.stored.id, {
      itens: [{ produtoId: p9001.id, quantidade: 2 }],
    }),
  ).rejects.toMatchObject({ codigo: "STATUS_NAO_EDITAVEL" });
  expect(order.saved()?.itens).toEqual(itens);
}

describe("order submission: lock race", () => {
  // The conditional lock write fails once because another request changed
  // the order between the read and the lock.
  function raceOnce(
    repository: ReturnType<typeof setup>["repository"],
    change: (
      stored: NonNullable<ReturnType<typeof repository.orders.get>>,
    ) => void,
  ) {
    const lock = repository.lockSubmission.bind(repository);
    return vi
      .spyOn(repository, "lockSubmission")
      .mockImplementationOnce(({ order }) => {
        const stored = repository.orders.get(order.id);
        if (!stored) throw new Error("Order was not stored.");
        change(stored);
        return Promise.resolve(false);
      })
      .mockImplementation(lock);
  }

  it("returns the sent order when a double click finds it already sent", async () => {
    const { draft, erp, repository } = setup();
    const order = await draft();
    const lock = raceOnce(repository, (stored) => {
      Object.assign(stored, {
        status: "ENVIADO_AO_ERP",
        numeroErp: "1001",
        atualizadoEm: new Date(started.getTime() + 1),
      });
    });

    await expect(order.send()).resolves.toMatchObject({
      status: "ENVIADO_AO_ERP",
      numeroErp: "1001",
    });
    expect(lock).toHaveBeenCalledTimes(1);
    expect(erp.criarPedido).not.toHaveBeenCalled();
  });

  it("answers JA_EM_ENVIO when the order is really being sent", async () => {
    const { draft, erp, repository } = setup();
    const order = await draft();
    const lock = raceOnce(repository, (stored) => {
      Object.assign(stored, { status: "ENVIANDO", atualizadoEm: started });
    });

    await expect(order.send()).rejects.toMatchObject({
      status: 409,
      extensions: { codigo: "JA_EM_ENVIO", statusPedido: "ENVIANDO" },
    });
    expect(lock).toHaveBeenCalledTimes(1);
    expect(erp.criarPedido).not.toHaveBeenCalled();
  });

  it("answers ENVIO_NAO_PERMITIDO when the order went to finance", async () => {
    const { draft, repository } = setup();
    const order = await draft();
    raceOnce(repository, (stored) => {
      Object.assign(stored, {
        status: "AGUARDANDO_FINANCEIRO",
        atualizadoEm: new Date(started.getTime() + 1),
      });
    });

    await expect(order.send()).rejects.toMatchObject({
      status: 409,
      extensions: {
        codigo: "ENVIO_NAO_PERMITIDO",
        statusPedido: "AGUARDANDO_FINANCEIRO",
      },
    });
  });

  it("tries the lock once more when the order is still a draft, and sends", async () => {
    const { draft, erp, repository } = setup();
    const order = await draft();
    erp.criarPedido.mockResolvedValueOnce(erpOrderFor(order.stored));
    const lock = raceOnce(repository, (stored) => {
      // A concurrent item save moved only the timestamp.
      Object.assign(stored, { atualizadoEm: new Date(started.getTime() - 1) });
    });

    await expect(order.send()).resolves.toMatchObject({
      status: "ENVIADO_AO_ERP",
    });
    expect(lock).toHaveBeenCalledTimes(2);
  });

  // The first lock fails with the order still in a start status, so the lock
  // is tried again; the second one fails after the order reached `status`.
  function failTwice(
    repository: ReturnType<typeof setup>["repository"],
    status: StatusPedido,
  ) {
    return vi
      .spyOn(repository, "lockSubmission")
      .mockResolvedValueOnce(false)
      .mockImplementationOnce(({ order }) => {
        saveStatus(repository, order.id, status);
        return Promise.resolve(false);
      });
  }

  describe.each([
    ["after the second lock fails", failTwice, 2],
    ["right after taking the lock", changeAfterLock, 1],
  ] as const)("%s", (_moment, contend, lockCalls) => {
    it("returns the order saved as sent", async () => {
      const { draft, erp, repository } = setup();
      const order = await draft();
      const lock = contend(repository, "ENVIADO_AO_ERP");

      await expect(order.send()).resolves.toMatchObject({
        status: "ENVIADO_AO_ERP",
        numeroErp: "1001",
      });
      expect(lock).toHaveBeenCalledTimes(lockCalls);
      expect(erp.criarPedido).not.toHaveBeenCalled();
    });

    it.each(["AGUARDANDO_FINANCEIRO", "APROVADO", "RECUSADO"] as const)(
      "answers ENVIO_NAO_PERMITIDO for an order saved as %s",
      async (status) => {
        const { draft, erp, repository } = setup();
        const order = await draft();
        const lock = contend(repository, status);

        await expect(order.send()).rejects.toMatchObject({
          status: 409,
          extensions: { codigo: "ENVIO_NAO_PERMITIDO", statusPedido: status },
        });
        expect(lock).toHaveBeenCalledTimes(lockCalls);
        expect(erp.criarPedido).not.toHaveBeenCalled();
      },
    );

    it("answers JA_EM_ENVIO for a send in progress", async () => {
      const { draft, erp, repository } = setup();
      const order = await draft();
      const lock = contend(repository, "ENVIANDO");

      await expect(order.send()).rejects.toMatchObject({
        status: 409,
        extensions: { codigo: "JA_EM_ENVIO", statusPedido: "ENVIANDO" },
      });
      expect(lock).toHaveBeenCalledTimes(lockCalls);
      expect(erp.criarPedido).not.toHaveBeenCalled();
    });

    // Not an HttpProblem: the error handler answers 500 without details and
    // logs the cause.
    it.each(["RASCUNHO", "BLOQUEADO_POR_CREDITO", "ERRO_DE_ENVIO"] as const)(
      "fails as an internal error naming the saved status %s",
      async (status) => {
        const { draft, erp, repository } = setup();
        const order = await draft();
        const lock = contend(repository, status);

        const error: unknown = await order.send().then(
          () => undefined,
          (reason: unknown) => reason,
        );

        expect(error).toBeInstanceOf(Error);
        expect(error).not.toBeInstanceOf(HttpProblem);
        expect((error as Error).message).toContain(status);
        expect(order.saved()?.status).toBe(status);
        expect(order.saved()?.historico.at(-1)?.para).not.toBe("ERRO_DE_ENVIO");
        expect(lock).toHaveBeenCalledTimes(lockCalls);
        expect(erp.criarPedido).not.toHaveBeenCalled();
      },
    );
  });
});

// What another request leaves saved while this one competes for the order.
function saveStatus(
  repository: ReturnType<typeof setup>["repository"],
  id: string,
  status: StatusPedido,
) {
  const stored = repository.orders.get(id);
  if (!stored) throw new Error("Order was not stored.");
  Object.assign(stored, {
    status,
    atualizadoEm: new Date(started.getTime() + 1),
    ...(status === "ENVIADO_AO_ERP" ? { numeroErp: "1001" } : {}),
  });
}

// This request takes the lock, and the order changes before it reads it again.
function changeAfterLock(
  repository: ReturnType<typeof setup>["repository"],
  status: StatusPedido,
) {
  const lock = repository.lockSubmission.bind(repository);
  return vi
    .spyOn(repository, "lockSubmission")
    .mockImplementationOnce(async (input) => {
      const locked = await lock(input);
      saveStatus(repository, input.order.id, status);
      return locked;
    });
}

describe("order submission: lock lease boundary", () => {
  async function sendingFor(ageMs: number) {
    const context = setup();
    const order = await staleSendFrom(context.draft, "RASCUNHO");
    order.stored.atualizadoEm = new Date(started.getTime() - ageMs);
    context.erp.criarPedido.mockResolvedValueOnce(erpOrderFor(order.stored));
    const lock = vi.spyOn(context.repository, "lockSubmission");
    return { ...context, order, lock };
  }

  it("answers JA_EM_ENVIO without locking at exactly 180000 ms", async () => {
    const { order, lock, erp } = await sendingFor(180_000);

    await expect(order.send()).rejects.toMatchObject({
      status: 409,
      extensions: { codigo: "JA_EM_ENVIO", statusPedido: "ENVIANDO" },
    });
    expect(lock).not.toHaveBeenCalled();
    expect(erp.criarPedido).not.toHaveBeenCalled();
  });

  it("takes the lock over and sends at 180001 ms", async () => {
    const { order, lock, erp } = await sendingFor(180_001);

    await expect(order.send()).resolves.toMatchObject({
      status: "ENVIADO_AO_ERP",
    });
    expect(lock).toHaveBeenCalledTimes(1);
    expect(erp.criarPedido).toHaveBeenCalledTimes(1);
  });
});

describe("order submission: exhausted deadline", () => {
  it("answers 503 CREDITO_NAO_CONFERIDO and restores the status before the create call", async () => {
    // The deadline passes after the price read, before the create call.
    let pricesRead = false;
    const { draft, erp, prices, page } = setup(() =>
      pricesRead ? deadline : started,
    );
    const order = await draft("BLOQUEADO_POR_CREDITO");
    erp.listProdutos.mockImplementation(() => {
      pricesRead = true;
      return Promise.resolve(page([prices]));
    });

    await expect(order.send()).rejects.toMatchObject({
      status: 503,
      extensions: { codigo: "CREDITO_NAO_CONFERIDO" },
    });
    expect(erp.criarPedido).not.toHaveBeenCalled();
    expect(order.saved()?.status).toBe("BLOQUEADO_POR_CREDITO");
  });

  // The deadline passes while the lock is read again, before the attempt is
  // counted: the ERP client would refuse to send, so nothing was created
  // (Bia's review of PR #40, 2026-12-05).
  it("answers 503 CREDITO_NAO_CONFERIDO when the deadline passes while the lock is confirmed", async () => {
    let pricesRead = false;
    let lockConfirmed = false;
    const { draft, erp, prices, page, repository } = setup(() =>
      lockConfirmed ? deadline : started,
    );
    const order = await draft("BLOQUEADO_POR_CREDITO");
    erp.listProdutos.mockImplementation(() => {
      pricesRead = true;
      return Promise.resolve(page([prices]));
    });
    const findOrder = repository.findOrder.bind(repository);
    vi.spyOn(repository, "findOrder").mockImplementation(async (id) => {
      const found = await findOrder(id);
      if (pricesRead) lockConfirmed = true;
      return found;
    });

    await expect(order.send()).rejects.toMatchObject({
      status: 503,
      extensions: { codigo: "CREDITO_NAO_CONFERIDO" },
    });
    expect(erp.criarPedido).not.toHaveBeenCalled();
    expect(order.saved()?.status).toBe("BLOQUEADO_POR_CREDITO");
  });

  it("answers 502 ERRO_DE_ENVIO after the create call", async () => {
    let afterCreate = false;
    const { draft, erp } = setup(() => (afterCreate ? deadline : started));
    const order = await draft();
    erp.criarPedido.mockImplementation(() => {
      afterCreate = true;
      return Promise.reject(unavailable);
    });

    await expect(order.send()).rejects.toMatchObject({
      status: 502,
      extensions: { codigo: "ERRO_DE_ENVIO" },
    });
    expect(erp.criarPedido).toHaveBeenCalledTimes(1);
    expect(order.saved()?.status).toBe("ERRO_DE_ENVIO");
  });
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

describe("order submission: ERP items checked both ways (PR #40 review)", () => {
  type ErpOrder = ReturnType<typeof erpOrderFor>;
  const quantityDiffers = (pedido: ErpOrder): ErpOrder => ({
    ...pedido,
    itens: pedido.itens.map((item) => ({ ...item, quantidade: 2 })),
  });
  const extraItem = (pedido: ErpOrder): ErpOrder => ({
    ...pedido,
    itens: [
      ...pedido.itens,
      {
        produto: "P99999",
        descricao: "Item extra",
        quantidade: 1,
        precoUnitarioCentavos: 1_000,
        subtotalCentavos: 1_000,
      },
    ],
  });

  describe.each([
    [
      "a different quantity",
      quantityDiffers,
      "O pedido Nº ERP 1001 tem quantidade diferente da do portal.",
    ],
    [
      "an extra item",
      extraItem,
      "O pedido Nº ERP 1001 tem item que não está no portal.",
    ],
  ] as const)("an ERP order with %s", (_label, change, motivo) => {
    it("is not accepted when the create returns it", async () => {
      const { draft, erp } = setup();
      const order = await draft();
      erp.criarPedido.mockResolvedValueOnce(change(erpOrderFor(order.stored)));

      await expect(order.send()).rejects.toMatchObject({
        status: 502,
        extensions: { codigo: "ERRO_DE_ENVIO" },
      });
      expect(erp.criarPedido).toHaveBeenCalledTimes(1);
      const stored = order.saved();
      expect(stored?.status).toBe("ERRO_DE_ENVIO");
      expect(stored?.numeroErp ?? null).toBeNull();
      expect(stored?.historico.at(-1)?.motivo).toBe(motivo);
    });

    it("is not accepted when reconciliation finds it", async () => {
      const { draft, erp, page } = setup();
      const order = await draft("ERRO_DE_ENVIO");
      erp.listPedidos.mockResolvedValue(
        page([change(erpOrderFor(order.stored))]),
      );

      await expect(order.send()).rejects.toMatchObject({
        status: 502,
        extensions: { codigo: "ERRO_DE_ENVIO" },
      });
      expect(erp.criarPedido).not.toHaveBeenCalled();
      const stored = order.saved();
      expect(stored?.status).toBe("ERRO_DE_ENVIO");
      expect(stored?.chaveEnvio).toBe(originalKey);
      expect(stored?.historico.at(-1)?.motivo).toBe(motivo);
    });
  });
});

describe("order submission: internal errors are not ERP outages (PR #40 review)", () => {
  it("restores the status and lets a database failure through as a 500", async () => {
    const { draft, erp, repository } = setup();
    const order = await draft("BLOQUEADO_POR_CREDITO");
    const failure = new Error("connection terminated");
    vi.spyOn(repository, "findUnbilledOrderCandidates").mockRejectedValueOnce(
      failure,
    );

    const outcome = order.send();
    await expect(outcome).rejects.toBe(failure);
    await expect(outcome).rejects.not.toBeInstanceOf(HttpProblem);
    expect(order.saved()?.status).toBe("BLOQUEADO_POR_CREDITO");
    expect(erp.criarPedido).not.toHaveBeenCalled();
    // RN-12: the return is in the history with its time and user.
    expect(order.saved()?.historico.at(-1)).toMatchObject({
      de: "ENVIANDO",
      para: "BLOQUEADO_POR_CREDITO",
      usuario: { id: patricia.id },
      em: expect.any(Date) as unknown,
    });
  });

  it("restores the status and lets a missing ERP configuration through as a 500", async () => {
    const { draft, erp, repository } = setup();
    const order = await draft();
    const withoutCreate = {
      getCliente: erp.getCliente,
      listTitulos: erp.listTitulos,
      listPedidos: erp.listPedidos,
      listProdutos: erp.listProdutos,
    };
    const service = new OrdersService(repository, () => started, withoutCreate);

    const outcome = service.submitOrder(patricia, order.stored.id, {
      totalConfirmadoCentavos: order.stored.totalCentavos,
    });
    await expect(outcome).rejects.toThrow("ERP submission is not configured.");
    await expect(outcome).rejects.not.toBeInstanceOf(HttpProblem);
    expect(order.saved()?.status).toBe("RASCUNHO");
  });
});

describe("order submission: history counts the real attempts (PR #40 review)", () => {
  it("says one attempt when the Retry-After wait would pass the deadline", async () => {
    const { draft, erp } = setup();
    const order = await draft();
    erp.criarPedido.mockRejectedValue(new ErpLimiteDeUsoError(300));

    await expect(order.send()).rejects.toMatchObject({
      status: 502,
      extensions: { codigo: "ERRO_DE_ENVIO" },
    });
    expect(erp.criarPedido).toHaveBeenCalledTimes(1);
    const motivo = order.saved()?.historico.at(-1)?.motivo;
    expect(motivo).not.toContain("3 tentativas");
    expect(motivo).toBe("O ERP não confirmou o pedido após 1 tentativa.");
  });
});

// PM review of PR #37 and #40 (2026-12-05), task 13.5: the two scenarios the
// contract review added had no behavior test.
describe("order submission: contract review scenarios", () => {
  it("answers 503 PRECOS_NAO_CONFERIDOS when the deadline runs out while reading prices", async () => {
    // The clock reaches the deadline during the price read. The double does
    // what the ERP client does with prazoFinal ("does not start a read whose
    // deadline has already passed", erp-client.test.ts).
    let now = started;
    const { draft, erp } = setup(() => now);
    const order = await draft("BLOQUEADO_POR_CREDITO");
    erp.listProdutos.mockImplementation(
      (_query: unknown, options?: { prazoFinal?: Date }) => {
        now = deadline;
        return options?.prazoFinal !== undefined && now >= options.prazoFinal
          ? Promise.reject(unavailable)
          : Promise.reject(new Error("The deadline was not passed."));
      },
    );

    await expect(order.send()).rejects.toMatchObject({
      status: 503,
      extensions: { codigo: "PRECOS_NAO_CONFERIDOS" },
    });
    expect(erp.listProdutos).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ prazoFinal: deadline }),
    );
    expect(erp.criarPedido).not.toHaveBeenCalled();
    expect(order.saved()?.status).toBe("BLOQUEADO_POR_CREDITO");
  });

  it("answers 502 when the read after the ERP number was saved fails, and a new submission returns the sent order", async () => {
    const { draft, erp, repository } = setup();
    const order = await draft();
    erp.criarPedido.mockResolvedValue(erpOrderFor(order.stored));
    const findOrder = repository.findOrder.bind(repository);
    const failRead = vi
      .spyOn(repository, "findOrder")
      .mockImplementation(async (id) => {
        const found = await findOrder(id);
        if (found?.status === "ENVIADO_AO_ERP")
          throw new Error("Database read failed.");
        return found;
      });

    await expect(order.send()).rejects.toMatchObject({
      status: 502,
      extensions: { codigo: "ERRO_DE_ENVIO" },
    });
    expect(order.saved()).toMatchObject({
      status: "ENVIADO_AO_ERP",
      numeroErp: "1001",
    });

    failRead.mockRestore();
    await expect(order.send()).resolves.toMatchObject({
      status: "ENVIADO_AO_ERP",
      numeroErp: "1001",
    });
    expect(erp.criarPedido).toHaveBeenCalledTimes(1);
  });
});

describe("order submission: wait between create attempts", () => {
  const erpUnavailable = new ErpIndisponivelError(undefined, {
    tipo: "INDISPONIVEL",
    erpStatus: 503,
  });

  // The create calls and the waits, in the order they happened.
  function recordSteps({ erp, wait }: ReturnType<typeof setup>) {
    const steps: string[] = [];
    wait.mockImplementation((ms) => {
      steps.push(`wait ${String(ms)}`);
      return Promise.resolve();
    });
    const create = (outcome: () => Promise<unknown>) => () => {
      steps.push("create");
      return outcome();
    };
    return { steps, create, erp };
  }

  it.each([
    ["an unavailable ERP (503)", erpUnavailable],
    ["the usage limit (429)", new ErpLimiteDeUsoError()],
  ])(
    "waits 500 ms and then 1000 ms after %s without Retry-After",
    async (_case, failure) => {
      const context = setup();
      const order = await context.draft();
      const { steps, create, erp } = recordSteps(context);
      const fail = create(() => Promise.reject(failure));
      erp.criarPedido
        .mockImplementationOnce(fail)
        .mockImplementationOnce(fail)
        .mockImplementationOnce(
          create(() => Promise.resolve(erpOrderFor(order.stored))),
        );

      await expect(order.send()).resolves.toMatchObject({
        status: "ENVIADO_AO_ERP",
      });
      expect(steps).toEqual([
        "create",
        "wait 500",
        "create",
        "wait 1000",
        "create",
      ]);
      expect(
        erp.criarPedido.mock.calls.map((call) => call[1] as unknown),
      ).toEqual([originalKey, originalKey, originalKey]);
    },
  );

  it("does not wait after the third attempt", async () => {
    const context = setup();
    const order = await context.draft();
    const { steps, create, erp } = recordSteps(context);
    erp.criarPedido.mockImplementation(
      create(() => Promise.reject(unavailable)),
    );

    await expect(order.send()).rejects.toMatchObject({
      status: 502,
      extensions: { codigo: "ERRO_DE_ENVIO" },
    });
    expect(steps).toEqual([
      "create",
      "wait 500",
      "create",
      "wait 1000",
      "create",
    ]);
    expect(order.saved()?.historico.at(-1)?.motivo).toBe(
      "O ERP não confirmou o pedido após 3 tentativas.",
    );
  });

  // The longer timeout covers a real 5 s sleep, so that a service that ignores
  // the injected wait fails on the assertion and not on the clock.
  it("waits for the Retry-After of the ERP instead of the growing wait", async () => {
    const { draft, erp, wait } = setup();
    const order = await draft();
    erp.criarPedido
      .mockRejectedValueOnce(
        new ErpIndisponivelError(5, { tipo: "INDISPONIVEL", erpStatus: 503 }),
      )
      .mockResolvedValueOnce(erpOrderFor(order.stored));

    await expect(order.send()).resolves.toMatchObject({
      status: "ENVIADO_AO_ERP",
    });
    expect(wait.mock.calls).toEqual([[5000]]);
  }, 10_000);

  it.each([
    {
      remaining: 500,
      waits: [],
      attempts: 1,
      motivo: "O ERP não confirmou o pedido após 1 tentativa.",
    },
    {
      remaining: 800,
      waits: [[500]],
      attempts: 2,
      motivo: "O ERP não confirmou o pedido após 2 tentativas.",
    },
  ])(
    "stops without waiting when the wait would reach the deadline ($remaining ms left)",
    async ({ remaining, waits, attempts, motivo }) => {
      let now = started;
      const { draft, erp, wait } = setup(() => now);
      const order = await draft();
      erp.criarPedido.mockImplementation(() => {
        now = new Date(deadline.getTime() - remaining);
        return Promise.reject(unavailable);
      });

      await expect(order.send()).rejects.toMatchObject({
        status: 502,
        extensions: { codigo: "ERRO_DE_ENVIO" },
      });
      expect(erp.criarPedido).toHaveBeenCalledTimes(attempts);
      expect(wait.mock.calls).toEqual(waits);
      expect(order.saved()?.historico.at(-1)?.motivo).toBe(motivo);
    },
  );
});
