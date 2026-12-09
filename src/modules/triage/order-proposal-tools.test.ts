import type Anthropic from "@anthropic-ai/sdk";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";

import {
  classification,
  orderProposal,
  proposedLine,
  setupOrderProposal,
  syntheticCustomer,
  syntheticProduct,
  toolUse,
} from "./order-proposal-test-doubles.js";
import {
  buildAgentClassificationRequest,
  buildAgentTriageRequest,
} from "./triage-request.js";
import { modelOutput } from "./triage-test-doubles.js";
import { orderToolArguments } from "./triage.schemas.js";

const modelInput = {
  modelo: "synthetic-model",
  documento: { formato: "pdf", base64: "dGVzdA==" },
} as const;

const customerToolNames = [
  "buscar_cliente_por_cnpj",
  "buscar_cliente_por_nome",
];
const orderToolNames = Object.keys(orderToolArguments);
const customerOrderTools = [
  "situacao_do_cliente",
  "consultar_credito",
  "consultar_titulos_vencidos",
] as const;

function requestTools(params: Anthropic.MessageCreateParamsNonStreaming) {
  return (
    params.tools?.filter(
      (tool): tool is Anthropic.Tool => "input_schema" in tool,
    ) ?? []
  );
}

function toolResults(params?: Anthropic.MessageCreateParamsNonStreaming) {
  return (
    params?.messages.flatMap<Anthropic.ToolResultBlockParam>(({ content }) =>
      typeof content === "string"
        ? []
        : [...content].filter(
            (block): block is Anthropic.ToolResultBlockParam =>
              block.type === "tool_result",
          ),
    ) ?? []
  );
}

function resultFor(
  results: Anthropic.ToolResultBlockParam[],
  id: string,
): unknown {
  const result = results.find(({ tool_use_id }) => tool_use_id === id);
  expect(result).toBeDefined();
  expect(result?.is_error).not.toBe(true);
  const content = result?.content;
  const json =
    typeof content === "string"
      ? content
      : content
          ?.filter((block) => block.type === "text")
          .map((block) => block.text)
          .join("");
  expect(typeof json).toBe("string");
  return JSON.parse(json ?? "") as unknown;
}

function lookupShape({
  codigoErp,
  descricao,
  unidade,
  ativo,
  precoTabelaCentavos,
}: ReturnType<typeof syntheticProduct>) {
  return { codigo: codigoErp, descricao, unidade, ativo, precoTabelaCentavos };
}

describe("read-only order extraction tools", () => {
  it("offers exactly the read-only order lookups during order extraction only", () => {
    const classificationTools = requestTools(
      buildAgentClassificationRequest(modelInput),
    );
    const contractTools = requestTools(
      buildAgentTriageRequest({ ...modelInput, tipo: "contrato" }),
    );
    const orderTools = requestTools(
      buildAgentTriageRequest({ ...modelInput, tipo: "pedido" }),
    );

    expect(classificationTools.map(({ name }) => name).sort()).toEqual(
      [...customerToolNames].sort(),
    );
    expect(contractTools.map(({ name }) => name).sort()).toEqual(
      [...customerToolNames].sort(),
    );
    expect(orderTools.map(({ name }) => name).sort()).toEqual(
      [...customerToolNames, ...orderToolNames].sort(),
    );
  });

  it("asks the model to preserve source lines and printed unit prices for application review", () => {
    const params = buildAgentTriageRequest({ ...modelInput, tipo: "pedido" });
    const instructions = [
      params.system,
      ...params.messages.map(({ content }) => content),
    ]
      .flat()
      .flatMap((part) =>
        typeof part === "string"
          ? [part]
          : part?.type === "text"
            ? [part.text]
            : [],
      )
      .join("\n");

    expect.soft(instructions).toContain("trecho_no_documento");
    expect.soft(instructions).toContain("preco_unitario_no_documento_centavos");
    expect(instructions).not.toMatch(
      /Consolidate a product that appears on several lines/i,
    );
  });

  it.each(customerOrderTools)(
    "publishes a C plus four digits input for %s",
    (name) => {
      const tool = requestTools(
        buildAgentTriageRequest({ ...modelInput, tipo: "pedido" }),
      ).find((candidate) => candidate.name === name);
      expect(tool?.input_schema).toBeDefined();
      const valid = new Ajv2020({ strict: false }).compile(
        tool?.input_schema ?? {},
      );
      expect(valid({ cliente: "C9901" })).toBe(true);
      for (const invalid of ["C991", "C99012", "X9901", "C99A1"]) {
        expect(valid({ cliente: invalid })).toBe(false);
      }
    },
  );

  it("returns at most ten catalog matches with the published fields for a description or code", async () => {
    const fixture = setupOrderProposal();
    const matches = Array.from({ length: 12 }, (_, index) =>
      syntheticProduct(`P${99010 + index}`, {
        descricao: `Conector sintético ${index + 1}`,
        unidade: "CX",
        ativo: index !== 0,
        precoTabelaCentavos: 700 + index,
      }),
    );
    const exact = syntheticProduct("P99030", {
      descricao: "Terminal de teste",
    });
    for (const product of [...matches, exact]) {
      fixture.products.set(product.codigoErp, product);
    }
    fixture.create
      .mockResolvedValueOnce(classification("pedido"))
      .mockResolvedValueOnce(
        toolUse(
          {
            id: "description",
            name: "buscar_produto",
            input: { termo: "Conector" },
          },
          {
            id: "code",
            name: "buscar_produto",
            input: { termo: exact.codigoErp },
          },
        ),
      )
      .mockResolvedValueOnce(modelOutput(orderProposal([proposedLine(exact)])));

    const result = await fixture.submit();

    const results = toolResults(fixture.create.mock.calls[2]?.[0]);
    expect(results.map(({ tool_use_id }) => tool_use_id).sort()).toEqual([
      "code",
      "description",
    ]);
    const byDescription = resultFor(results, "description");
    expect(Array.isArray(byDescription)).toBe(true);
    const rows = byDescription as unknown[];
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThanOrEqual(10);
    expect(new Set(rows.map((row) => JSON.stringify(row))).size).toBe(
      rows.length,
    );
    const expected = matches.map(lookupShape);
    for (const row of rows) expect(expected).toContainEqual(row);
    expect(resultFor(results, "code")).toEqual([lookupShape(exact)]);
    expect(result.pedido).toMatchObject({
      itens: [{ produto: exact, situacao: "CONFERIDO" }],
    });
  });

  it("returns the exact product code first when description matches fill the limit", async () => {
    const fixture = setupOrderProposal();
    const exact = syntheticProduct("P99030", { descricao: "Produto exato" });
    const matches = Array.from({ length: 12 }, (_, index) =>
      syntheticProduct(`P${99010 + index}`, {
        descricao: `Complemento de teste para ${exact.codigoErp}`,
      }),
    );
    for (const product of [...matches, exact]) {
      fixture.products.set(product.codigoErp, product);
    }
    fixture.create
      .mockResolvedValueOnce(classification("pedido"))
      .mockResolvedValueOnce(
        toolUse({
          id: "exact-code",
          name: "buscar_produto",
          input: { termo: exact.codigoErp },
        }),
      )
      .mockResolvedValueOnce(modelOutput(orderProposal([proposedLine(exact)])));

    await fixture.submit();

    const results = toolResults(fixture.create.mock.calls[2]?.[0]);
    const rows = resultFor(results, "exact-code") as ReturnType<
      typeof lookupShape
    >[];
    expect.soft(rows).toHaveLength(10);
    expect.soft(new Set(rows.map(({ codigo }) => codigo)).size).toBe(10);
    expect(rows[0]).toEqual(lookupShape(exact));
  });

  it("describes successful and failed order lookup steps in Brazilian Portuguese", async () => {
    const fixture = setupOrderProposal();
    const product = syntheticProduct();
    const customer = syntheticCustomer();
    fixture.products.set(product.codigoErp, product);
    fixture.customers.set(customer.id, customer);
    fixture.receivables.set(
      customer.id,
      [150, 200].map((valorCentavos, index) => ({
        numero: `T-TEST-STEP-${index}`,
        parcela: 1,
        valorCentavos,
        vencimento: new Date("2026-12-08"),
        status: "VENCIDO",
        origem: "ERP",
      })),
    );
    const input = { cliente: customer.codigoErp };
    fixture.create
      .mockResolvedValueOnce(classification("pedido"))
      .mockResolvedValueOnce(
        toolUse(
          {
            id: "product",
            name: "buscar_produto",
            input: { termo: product.codigoErp },
          },
          {
            id: "no-product",
            name: "buscar_produto",
            input: { termo: "Peça ausente" },
          },
          { id: "status", name: "situacao_do_cliente", input },
          { id: "credit", name: "consultar_credito", input },
          { id: "overdue", name: "consultar_titulos_vencidos", input },
          {
            id: "invalid",
            name: "consultar_credito",
            input: { cliente: "C99" },
          },
        ),
      )
      .mockResolvedValueOnce(
        modelOutput(orderProposal([proposedLine(product)])),
      );

    const uploaded = await fixture.submit();
    const read = await fixture.get(uploaded.id);
    const details = [
      "A busca de produtos encontrou 1 produto.",
      "A busca de produtos encontrou 0 produtos.",
      "A consulta da situação do cliente encontrou 1 resultado.",
      "A consulta de crédito encontrou 1 resultado.",
      "A consulta de títulos vencidos encontrou 2 títulos vencidos.",
      "A consulta de crédito não pôde ser concluída.",
    ];
    for (const result of [uploaded, read]) {
      expect
        .soft(
          result.passos
            .filter(({ acao }) => acao === "LOOK_UP_ORDER_DATA")
            .map(({ detalhe }) => detalhe),
        )
        .toEqual(details);
    }
  });

  it.each(["VENDEDOR", "GERENTE"] as const)(
    "applies the uploading %s's portfolio access to both financial tools",
    async (role) => {
      const fixture = setupOrderProposal(role);
      const product = syntheticProduct();
      const customer = syntheticCustomer("C9901", {
        codigoVendedor: "V9002",
        limiteCreditoCentavos: 99_821,
      });
      fixture.products.set(product.codigoErp, product);
      fixture.customers.set(customer.id, customer);
      fixture.receivables.set(customer.id, [
        {
          numero: "T-TEST-PRIVATE",
          parcela: 1,
          valorCentavos: 12_345,
          vencimento: new Date("2026-12-08"),
          status: "VENCIDO",
          origem: "ERP",
        },
      ]);
      const input = { cliente: customer.codigoErp };
      fixture.create
        .mockResolvedValueOnce(classification("pedido"))
        .mockResolvedValueOnce(
          toolUse(
            { id: "credit", name: "consultar_credito", input },
            { id: "overdue", name: "consultar_titulos_vencidos", input },
          ),
        )
        .mockResolvedValueOnce(
          modelOutput(orderProposal([proposedLine(product)])),
        );

      const uploaded = await fixture.submit();
      expect(uploaded.situacao).toBe("AGUARDANDO_CONFIRMACAO");

      const results = toolResults(fixture.create.mock.calls[2]?.[0]);
      if (role === "GERENTE") {
        expect(resultFor(results, "credit")).toEqual({
          limiteDisponivelCentavos: 87_476,
        });
        expect(resultFor(results, "overdue")).toMatchObject([
          { numero: "T-TEST-PRIVATE", valorCentavos: 12_345 },
        ]);
      } else {
        expect.soft(results).toMatchObject([
          { tool_use_id: "credit", is_error: true },
          { tool_use_id: "overdue", is_error: true },
        ]);
        for (const { content } of results) {
          const json = typeof content === "string" ? content : "{}";
          expect.soft(JSON.parse(json)).toEqual({ error: expect.any(String) });
          expect.soft(json).not.toMatch(/87476|12345|T-TEST-PRIVATE/);
        }
      }
    },
  );

  it("runs the status, credit and overdue tool calls and calculates alerts from the current registry", async () => {
    const fixture = setupOrderProposal();
    const customer = syntheticCustomer("C9901", {
      status: "BLOQUEADO",
      limiteCreditoCentavos: 987,
    });
    const product = syntheticProduct("P99001", {
      precoTabelaCentavos: 850,
      ativo: false,
    });
    fixture.customers.set(customer.id, customer);
    fixture.products.set(product.codigoErp, product);
    fixture.receivables.set(customer.id, [
      {
        numero: "T-ORDER-TOOLS",
        parcela: 1,
        valorCentavos: 123,
        vencimento: new Date("2026-12-08"),
        status: "VENCIDO",
        origem: "ERP",
      },
    ]);
    const observation = {
      categoria: "ITEM_CONSOLIDADO",
      detalhe: "O PDF menciona itens em conjunto.",
    } as const;
    const proposal = orderProposal(
      [
        {
          ...proposedLine(product),
          preco_unitario_no_documento_centavos: 1_000,
        },
      ],
      {
        cliente: customer.codigoErp,
        cnpj_no_documento: customer.cnpj,
        alertas: [observation],
      },
    );
    const input = { cliente: customer.codigoErp };
    fixture.create
      .mockResolvedValueOnce(classification("pedido"))
      .mockResolvedValueOnce(
        toolUse(
          {
            id: "product",
            name: "buscar_produto",
            input: { termo: product.codigoErp },
          },
          { id: "status", name: "situacao_do_cliente", input },
          { id: "credit", name: "consultar_credito", input },
          { id: "overdue", name: "consultar_titulos_vencidos", input },
        ),
      )
      .mockImplementationOnce(() => {
        fixture.customers.set(customer.id, {
          ...customer,
          status: "ATIVO",
          limiteCreditoCentavos: 10_000,
        });
        fixture.receivables.set(customer.id, []);
        fixture.products.set(product.codigoErp, {
          ...product,
          precoTabelaCentavos: 1_000,
          ativo: true,
        });
        return Promise.resolve(modelOutput(proposal));
      });

    const result = await fixture.submit();

    const results = toolResults(fixture.create.mock.calls[2]?.[0]);
    expect(results.map(({ tool_use_id }) => tool_use_id).sort()).toEqual([
      "credit",
      "overdue",
      "product",
      "status",
    ]);
    expect(resultFor(results, "product")).toEqual([lookupShape(product)]);
    expect(JSON.stringify(resultFor(results, "status"))).toContain("BLOQUEADO");
    expect(JSON.stringify(resultFor(results, "credit"))).toContain("864");
    expect(JSON.stringify(resultFor(results, "overdue"))).toContain("123");
    expect(result).toMatchObject({
      observacoes: [observation],
      alertas: [],
      cliente: { id: customer.id, status: "ATIVO" },
      pedido: {
        totalErpCentavos: 2_000,
        limiteDisponivelCentavos: 10_000,
        alertas: [],
        itens: [{ produto: { precoTabelaCentavos: 1_000 } }],
      },
    });
  });
  it("returns tool errors for invalid lookup arguments and a missing customer and completes extraction", async () => {
    const fixture = setupOrderProposal();
    const product = syntheticProduct();
    fixture.products.set(product.codigoErp, product);
    const validProposal = orderProposal([proposedLine(product)]);
    fixture.create
      .mockResolvedValueOnce(classification("pedido"))
      .mockResolvedValueOnce(
        toolUse(
          { id: "empty-term", name: "buscar_produto", input: { termo: "   " } },
          {
            id: "invalid-code",
            name: "situacao_do_cliente",
            input: { cliente: "C99" },
          },
          {
            id: "missing-credit-customer",
            name: "consultar_credito",
            input: { cliente: "C9999" },
          },
          {
            id: "missing-overdue-customer",
            name: "consultar_titulos_vencidos",
            input: { cliente: "C9999" },
          },
        ),
      )
      .mockResolvedValueOnce(modelOutput(validProposal));

    const result = await fixture.submit();

    expect(toolResults(fixture.create.mock.calls[2]?.[0])).toMatchObject([
      { tool_use_id: "empty-term", is_error: true },
      { tool_use_id: "invalid-code", is_error: true },
      { tool_use_id: "missing-credit-customer", is_error: true },
      { tool_use_id: "missing-overdue-customer", is_error: true },
    ]);
    expect(result).toMatchObject({
      situacao: "AGUARDANDO_CONFIRMACAO",
      pedido: { itens: [{ produto: product, situacao: "CONFERIDO" }] },
    });
  });
});
