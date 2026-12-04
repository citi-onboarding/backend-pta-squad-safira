import { describe, expect, it } from "vitest";

import { createOpenApiDocument } from "../../shared/http/openapi.js";
import "./orders.openapi.js";
import {
  ORDER_PAGE_SIZE,
  ORDER_PROBLEM_TYPES,
  orderPageSchema,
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

  it("publishes the order list with its query and page response", () => {
    const list = document.paths?.["/pedidos"]?.get;

    expect(
      list?.parameters?.map(
        (parameter) => "name" in parameter && parameter.name,
      ),
    ).toEqual(["cliente", "clienteId", "status", "vendedor", "pagina"]);
    expect(responseCodes(list)).toEqual(["200", "400", "401", "403"]);
    expect(list?.description).toContain("RN-08");
    expect(list?.description).toContain("sales manager created");
  });

  it("publishes the client id filter with the same schema as Order.cliente.id", () => {
    interface ObjectSchema {
      properties?: Record<string, ObjectSchema>;
    }
    const clienteId = document.paths?.["/pedidos"]?.get?.parameters?.find(
      (parameter) => "name" in parameter && parameter.name === "clienteId",
    ) as { schema?: { format?: string } } | undefined;
    const order = document.components?.schemas?.Order as ObjectSchema;

    expect(clienteId?.schema?.format).toBe(
      (order.properties?.cliente?.properties?.id as { format?: string }).format,
    );
  });

  it("publishes the salespeople of the order list filter before /pedidos/{id}", () => {
    const paths = Object.keys(document.paths ?? {});

    expect(responseCodes(document.paths?.["/pedidos/vendedores"]?.get)).toEqual(
      ["200", "401", "403"],
    );
    expect(paths.indexOf("/pedidos/vendedores")).toBeLessThan(
      paths.indexOf("/pedidos/{id}"),
    );
  });

  it("publishes a page of 25 orders with the order list item fields", () => {
    const page = document.components?.schemas?.OrderPage as
      { properties?: Record<string, { enum?: number[] }> } | undefined;
    const item = document.components?.schemas?.OrderListItem as
      { required?: string[] } | undefined;

    expect(page?.properties?.tamanhoPagina?.enum).toEqual([ORDER_PAGE_SIZE]);
    expect(ORDER_PAGE_SIZE).toBe(25);
    expect(item?.required?.sort()).toEqual(
      [
        "id",
        "numero",
        "cliente",
        "vendedor",
        "criadoEm",
        "status",
        "numeroErp",
        "totalCentavos",
        "criadoPor",
      ].sort(),
    );
  });

  it("publishes the client id of a listed order with the same schema as Order", () => {
    interface ObjectSchema {
      properties?: Record<string, ObjectSchema>;
      required?: string[];
    }
    const schemas = document.components?.schemas ?? {};
    const listed = (schemas.OrderListItem as ObjectSchema).properties?.cliente;
    const order = (schemas.Order as ObjectSchema).properties?.cliente;

    expect(listed?.required).toContain("id");
    expect(listed?.properties?.id).toEqual(order?.properties?.id);
  });

  it("publishes an order page example that satisfies its schema", () => {
    const example = (
      document.components?.schemas?.OrderPage as
        { example?: unknown } | undefined
    )?.example;

    expect(example).toBeDefined();
    expect(orderPageSchema.safeParse(example).success).toBe(true);
  });

  it("rejects an order page example that breaks the contract", () => {
    const page = orderPageSchema.parse(
      (document.components?.schemas?.OrderPage as { example?: unknown })
        .example,
    );

    expect(
      orderPageSchema.safeParse({ ...page, tamanhoPagina: 60 }).success,
    ).toBe(false);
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
    const creditRefs = JSON.stringify(schemas).match(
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
