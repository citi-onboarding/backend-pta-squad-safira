import { describe, expect, it } from "vitest";

import { createOpenApiDocument } from "../../shared/http/openapi.js";
import "./orders.openapi.js";
import {
  ORDER_PROBLEM_TYPES,
  orderAlreadySendingProblemSchema,
  orderErpRejectedProblemSchema,
  orderInactiveCustomerProblemSchema,
  orderPricesChangedProblemSchema,
  submitOrderBodySchema,
} from "./orders.schemas.js";

function responseCodes(operation: { responses?: object } | undefined) {
  return Object.keys(operation?.responses ?? {}).sort();
}

describe("orders OpenAPI contract", () => {
  const document = createOpenApiDocument();

  it("publishes opening a draft with 201 for a new one and 200 for an existing one", () => {
    expect(responseCodes(document.paths?.["/pedidos"]?.post)).toEqual([
      "200",
      "201",
      "400",
      "401",
      "403",
      "404",
      "422",
    ]);
  });

  it("publishes reading an order", () => {
    expect(responseCodes(document.paths?.["/pedidos/{id}"]?.get)).toEqual([
      "200",
      "400",
      "401",
      "403",
      "404",
    ]);
  });

  it("publishes replacing the items with 409 for a closed status and 422 for the rules", () => {
    expect(responseCodes(document.paths?.["/pedidos/{id}/itens"]?.put)).toEqual(
      ["200", "400", "401", "403", "404", "409", "422"],
    );
  });

  it("uses the shared CreditPosition component in the order", () => {
    const schemas = document.components?.schemas ?? {};
    const creditRefs = JSON.stringify(schemas.Order).match(
      /#\/components\/schemas\/CreditPosition"/g,
    );

    expect(Object.keys(schemas)).toEqual(
      expect.arrayContaining(["Order", "OrderItem", "CreditPosition"]),
    );
    expect(
      Object.keys(schemas).filter((name) => name.startsWith("Credit")),
    ).toEqual(["CreditPosition"]);
    expect(creditRefs).toHaveLength(1);
  });

  it("answers the 409 and 422 of the order routes with the OrderProblem schema", () => {
    const problemRef = {
      "application/problem+json": {
        schema: { $ref: "#/components/schemas/OrderProblem" },
      },
    };
    const post = document.paths?.["/pedidos"]?.post?.responses;
    const put = document.paths?.["/pedidos/{id}/itens"]?.put?.responses;

    expect(post?.["422"]).toMatchObject({ content: problemRef });
    expect(put?.["409"]).toMatchObject({ content: problemRef });
    expect(put?.["422"]).toMatchObject({ content: problemRef });
  });

  it("describes the items in the order the user entered them", () => {
    const order = document.components?.schemas?.Order as
      { properties?: Record<string, { description?: string }> } | undefined;

    expect(order?.properties?.itens?.description).toMatch(
      /^In the order each product first appeared/,
    );
  });

  it("describes the history as newest first", () => {
    const order = document.components?.schemas?.Order as
      { properties?: Record<string, { description?: string }> } | undefined;

    expect(order?.properties?.historico?.description).toMatch(/^Newest first/);
  });

  it("documents an amount above the database limit on the 422 of the items", () => {
    const put = document.paths?.["/pedidos/{id}/itens"]?.put?.responses;
    const description = (put?.["422"] as { description?: string } | undefined)
      ?.description;

    expect(description).toContain("VALOR_ACIMA_DO_PERMITIDO");
    expect(description).toContain("2147483647");
    expect(ORDER_PROBLEM_TYPES.VALOR_ACIMA_DO_PERMITIDO).toBe(
      "https://distrilux.dev/problems/amount-too-large",
    );
  });

  it("publishes the problem codes and the optional produtoId", () => {
    const problem = document.components?.schemas?.OrderProblem as
      | {
          required?: string[];
          properties?: Record<string, { enum?: string[] }>;
        }
      | undefined;

    expect(problem?.properties?.codigo?.enum).toEqual([
      "CLIENTE_BLOQUEADO",
      "CLIENTE_INATIVO",
      "QUANTIDADE_INVALIDA",
      "LIMITE_DE_ITENS",
      "PRODUTO_INATIVO",
      "PRODUTO_NAO_ENCONTRADO",
      "VALOR_ACIMA_DO_PERMITIDO",
      "STATUS_NAO_EDITAVEL",
    ]);
    expect(problem?.properties).toHaveProperty("produtoId");
    expect(problem?.required).toContain("codigo");
    expect(problem?.required).not.toContain("produtoId");
  });
});

describe("order submission OpenAPI contract", () => {
  const document = createOpenApiDocument();
  const submit = document.paths?.["/pedidos/{id}/enviar"]?.post;

  it("publishes submission outcomes and reuses the full Order response", () => {
    expect(responseCodes(submit)).toEqual([
      "200",
      "400",
      "401",
      "403",
      "404",
      "409",
      "422",
      "502",
      "503",
    ]);
    expect(submit?.responses?.["200"]).toMatchObject({
      content: {
        "application/json": { schema: { $ref: "#/components/schemas/Order" } },
      },
    });
  });

  it("documents session and portfolio failures for submission", () => {
    expect(submit?.responses?.["401"]).toMatchObject({
      description: "No valid session",
    });
    expect(submit?.responses?.["404"]).toMatchObject({
      description: expect.stringContaining("RN-08"),
    });
  });

  it.each([409, 422, 502, 503])(
    "publishes a Problem Details schema and examples for %i",
    (status) => {
      expect(submit?.responses?.[String(status)]).toMatchObject({
        content: {
          "application/problem+json": {
            schema: expect.any(Object),
            examples: expect.any(Object),
          },
        },
      });
    },
  );

  it("publishes the public inactive customer values", () => {
    const schemas = JSON.stringify(document.components?.schemas);
    expect(schemas).toContain('"statusCliente"');
    expect(schemas).toContain('"NAO_ENCONTRADO"');
    expect(schemas).not.toContain('"NAO_ENCONTRADO_NO_ERP"');
  });

  it("documents the conflict for both statuses that preserve the send payload", () => {
    const response = document.paths?.["/pedidos/{id}/itens"]?.put?.responses?.[
      "409"
    ] as { description?: string } | undefined;
    expect(response?.description).toContain("ENVIANDO");
    expect(response?.description).toContain("ERRO_DE_ENVIO");
    expect(response?.description).toContain("STATUS_NAO_EDITAVEL");
  });
});

describe("order submission schemas", () => {
  const problem = {
    type: "https://distrilux.dev/problems/example",
    title: "Conflict",
    detail: "The order is already being sent.",
    instance: "/pedidos/example/enviar",
    requestId: "test-request",
  };

  it("accepts an empty request and an integer confirmation in cents", () => {
    expect(submitOrderBodySchema.safeParse({}).success).toBe(true);
    expect(
      submitOrderBodySchema.safeParse({ totalConfirmadoCentavos: 12500 })
        .success,
    ).toBe(true);
    for (const value of [-1, 1.5, "12500", null]) {
      expect(
        submitOrderBodySchema.safeParse({ totalConfirmadoCentavos: value })
          .success,
      ).toBe(false);
    }
  });

  it("keeps the HTTP status separate from the order status", () => {
    const payload = {
      ...problem,
      status: 409,
      codigo: "JA_EM_ENVIO",
      statusPedido: "AGUARDANDO_FINANCEIRO",
    };
    expect(orderAlreadySendingProblemSchema.safeParse(payload).success).toBe(
      true,
    );
    expect(
      orderAlreadySendingProblemSchema.safeParse({
        ...payload,
        status: "ENVIANDO",
      }).success,
    ).toBe(false);
    expect(
      orderAlreadySendingProblemSchema.safeParse({
        ...payload,
        statusPedido: undefined,
      }).success,
    ).toBe(false);
  });

  it("accepts only public inactive customer states", () => {
    const payload = { ...problem, status: 422, codigo: "CLIENTE_NAO_ATIVO" };
    for (const statusCliente of ["BLOQUEADO", "INATIVO", "NAO_ENCONTRADO"]) {
      expect(
        orderInactiveCustomerProblemSchema.safeParse({
          ...payload,
          statusCliente,
        }).success,
      ).toBe(true);
    }
    expect(
      orderInactiveCustomerProblemSchema.safeParse({
        ...payload,
        statusCliente: "NAO_ENCONTRADO_NO_ERP",
      }).success,
    ).toBe(false);
  });

  it("allows uppercase inside an ERP reason without terminal punctuation or whitespace", () => {
    const payload = { ...problem, status: 422, codigo: "ERP_RECUSOU" };
    expect(
      orderErpRejectedProblemSchema.safeParse({
        ...payload,
        motivo: "produto Cabo Flexível indisponível",
      }).success,
    ).toBe(true);
    for (const motivo of [
      "",
      "Produto indisponível",
      "produto indisponível.",
    ]) {
      expect(
        orderErpRejectedProblemSchema.safeParse({ ...payload, motivo }).success,
      ).toBe(false);
    }
  });
});

it("documents stale confirmation with no individual price changes", () => {
  const payload = {
    type: "https://distrilux.dev/problems/order-prices-changed",
    title: "Conflict",
    status: 409,
    detail: "The confirmed total differs from the current order total.",
    instance: "/pedidos/example/enviar",
    requestId: "test-request",
    codigo: "PRECOS_MUDARAM",
    itens: [],
    totalAnteriorCentavos: 10000,
    novoTotalCentavos: 12500,
  };
  expect(orderPricesChangedProblemSchema.parse(payload)).toEqual(payload);

  const response =
    createOpenApiDocument().paths?.["/pedidos/{id}/enviar"]?.post?.responses?.[
      "409"
    ];
  expect(response).toMatchObject({
    description: expect.stringContaining("empty list"),
    content: {
      "application/problem+json": {
        examples: {
          staleConfirmation: { value: { itens: [], novoTotalCentavos: 12500 } },
          pricesChanged: {
            value: { itens: [{ antesCentavos: 10000, agoraCentavos: 12500 }] },
          },
        },
      },
    },
  });
});

it("documents the idempotent success for an already-sent order", () => {
  const submit = createOpenApiDocument().paths?.["/pedidos/{id}/enviar"]?.post;
  const success = submit?.responses?.["200"] as
    { description?: string } | undefined;

  expect(success?.description).toMatch(
    /submitted now.*reconciliation.*already sent/i,
  );
  expect(submit?.responses?.["200"]).toMatchObject({
    content: {
      "application/json": {
        schema: { $ref: "#/components/schemas/Order" },
        example: { status: "ENVIADO_AO_ERP", numeroErp: expect.any(String) },
      },
    },
  });
});

it("documents the current states that can return JA_EM_ENVIO", () => {
  const submit = createOpenApiDocument().paths?.["/pedidos/{id}/enviar"]?.post;
  const conflict = submit?.responses?.["409"] as
    { description?: string } | undefined;

  expect(conflict?.description).toMatch(
    /ENVIANDO.*AGUARDANDO_FINANCEIRO.*APROVADO.*RECUSADO/,
  );
  expect(conflict?.description).toContain("ENVIADO_AO_ERP returns 200");
});
