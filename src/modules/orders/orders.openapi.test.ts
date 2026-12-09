import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";

import { StatusPedido } from "../../shared/database/generated/enums.js";
import { createOpenApiDocument } from "../../shared/http/openapi.js";
import "./orders.openapi.js";
import {
  ORDER_PAGE_SIZE,
  ORDER_PROBLEM_TYPES,
  OPEN_DRAFT_PROBLEM_TYPES,
  openDraftBodySchema,
  orderPageSchema,
  orderSchema,
  orderExpiredContractProblemSchema,
  SUBMISSION_LOCK_STATUSES,
  orderAlreadySendingProblemSchema,
  orderEmptyProblemSchema,
  orderErpRejectedProblemSchema,
  orderInactiveCustomerProblemSchema,
  orderPricesChangedProblemSchema,
  orderPricesUnavailableProblemSchema,
  orderProductUnavailableProblemSchema,
  orderSubmissionNotAllowedProblemSchema,
  orderSubmittedSchema,
  submitOrderBodySchema,
} from "./orders.schemas.js";

// The generated openapi.json, validated as clients will validate it: a schema
// test needs a positive case here, because a schema that refuses everything
// passes any battery of refusals (design: "Published schemas are tested").
const publishedDocument = JSON.parse(
  readFileSync(new URL("../../../openapi.json", import.meta.url), "utf8"),
) as Record<string, unknown>;

function publishedValidator() {
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  ajv.addFormat(
    "uuid",
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  );
  ajv.addFormat(
    "date-time",
    (value: string) => !Number.isNaN(Date.parse(value)),
  );
  ajv.addFormat("date", /^\d{4}-\d{2}-\d{2}$/);
  ajv.addFormat("uri", /^[a-z][a-z0-9+.-]*:\S+$/i);
  ajv.addFormat("email", /^[^\s@]+@[^\s@]+$/);
  ajv.addSchema(publishedDocument, "openapi.json");
  return (pointer: string[]) =>
    ajv.compile({
      $ref: `openapi.json#/${pointer
        .map((part) =>
          encodeURIComponent(part.replaceAll("~", "~0").replaceAll("/", "~1")),
        )
        .join("/")}`,
    });
}

interface Example {
  where: string;
  schema: string[];
  value: unknown;
}

// Every example in the document with the schema it documents: a media type's
// example(s) against its schema, and a schema's own example against itself.
function publishedExamples(
  node: unknown,
  path: string[] = [],
  found: Example[] = [],
): Example[] {
  if (node === null || typeof node !== "object") return found;
  const record = node as Record<string, unknown>;
  if ("schema" in record && ("example" in record || "examples" in record)) {
    if ("example" in record) {
      found.push({
        where: path.join("/"),
        schema: [...path, "schema"],
        value: record.example,
      });
    }
    for (const [name, example] of Object.entries(
      (record.examples ?? {}) as Record<string, { value?: unknown }>,
    )) {
      found.push({
        where: `${path.join("/")}#${name}`,
        schema: [...path, "schema"],
        value: example.value,
      });
    }
  } else if ("example" in record && !path.includes("examples")) {
    found.push({ where: path.join("/"), schema: path, value: record.example });
  }
  for (const [key, child] of Object.entries(record)) {
    if (key === "example" || key === "examples") continue;
    publishedExamples(child, [...path, key], found);
  }
  return found;
}

function responseCodes(operation: { responses?: object } | undefined) {
  return Object.keys(operation?.responses ?? {}).sort();
}

describe("orders OpenAPI contract", () => {
  const document = createOpenApiDocument();

  it("publishes opening a draft, including document confirmation conflicts", () => {
    expect(responseCodes(document.paths?.["/pedidos"]?.post)).toEqual([
      "200",
      "201",
      "400",
      "401",
      "403",
      "404",
      "409",
      "422",
    ]);
  });

  it("accepts both manual and document-linked draft requests", () => {
    const manual = { clienteId: "20000000-0000-4000-8000-000000000001" };
    const fromDocument = {
      ...manual,
      documentoId: "10000000-0000-4000-8000-000000000001",
    };
    const published = publishedValidator()([
      "components",
      "schemas",
      "OpenOrderDraft",
    ]);

    for (const body of [manual, fromDocument]) {
      expect(openDraftBodySchema.parse(body)).toEqual(body);
      expect(published(body)).toBe(true);
    }
    for (const documentoId of ["not-a-uuid", null]) {
      const body = { ...manual, documentoId };
      expect(openDraftBodySchema.safeParse(body).success).toBe(false);
      expect(published(body)).toBe(false);
    }
    expect(document.paths?.["/pedidos"]?.post?.requestBody).toMatchObject({
      content: {
        "application/json": {
          examples: {
            fromDocument: { value: { documentoId: expect.any(String) } },
          },
        },
      },
    });
  });

  it.each([
    ["409", ["DOCUMENTO_JA_CONFIRMADO"]],
    [
      "422",
      [
        "CLIENTE_BLOQUEADO",
        "CLIENTE_INATIVO",
        "DOCUMENTO_NAO_ENCONTRADO",
        "DOCUMENTO_INVALIDO",
        "DOCUMENTO_DE_OUTRO_CLIENTE",
      ],
    ],
  ] as const)(
    "publishes the exact problem examples and accepts their codes for %s",
    (status, codes) => {
      const schema = [
        "paths",
        "/pedidos",
        "post",
        "responses",
        status,
        "content",
        "application/problem+json",
        "schema",
      ];
      const examples = publishedExamples(publishedDocument)
        .filter((example) => example.schema.join("/") === schema.join("/"))
        .map((example) => example.value);
      expect(examples).toEqual(
        codes.map((codigo) =>
          expect.objectContaining({ codigo, status: Number(status) }),
        ),
      );

      const published = publishedValidator()(schema);
      for (const example of examples) expect(published(example)).toBe(true);
      const [example] = examples;
      assert(example && typeof example === "object");
      expect(published({ ...example, codigo: "QUANTIDADE_INVALIDA" })).toBe(
        false,
      );
      expect(published({ ...example, status: 400 })).toBe(false);
    },
  );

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

  // PM review of PR #41 (2026-12-05): the ERP has no salesperson code, so
  // codigoVendedor holds the salesperson's name in the ERP.
  it("publishes the salesperson filter as the salesperson's name in the ERP", () => {
    const vendedor = document.paths?.["/pedidos"]?.get?.parameters?.find(
      (parameter) => "name" in parameter && parameter.name === "vendedor",
    ) as { description?: string; schema?: { example?: string } } | undefined;
    const salespeople = document.components?.schemas?.OrderSalespeople as {
      description?: string;
      example?: { codigoVendedor: string }[];
      items?: { description?: string };
    };

    expect(vendedor?.schema?.example).toBe("Patrícia Lins");
    expect(vendedor?.description).toContain(
      "the salesperson's name in the ERP, which the ERP uses as the code",
    );
    expect(vendedor?.description).toContain("URL-encoded");
    expect(vendedor?.description).toContain(
      "A salesperson who sends a non-empty value gets 403",
    );
    expect(salespeople.example?.map((entry) => entry.codigoVendedor)).toEqual([
      "Juliana Freitas",
      "Patrícia Lins",
    ]);
    expect(salespeople.description).toContain(
      "One entry per codigoVendedor, ordered by codigoVendedor",
    );
    expect(salespeople.items?.description).toBe(
      "A portfolio: codigoVendedor is the salesperson's name in the ERP, and nome the name of the active salesperson user with that codigoVendedor, if there is one.",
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

  it("answers the 409 and 422 of item replacement with the OrderProblem schema", () => {
    const problemRef = {
      "application/problem+json": {
        schema: { $ref: "#/components/schemas/OrderProblem" },
      },
    };
    const put = document.paths?.["/pedidos/{id}/itens"]?.put?.responses;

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

  it("publishes submission outcomes and a dedicated submitted-order response", () => {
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
        "application/json": {
          schema: { $ref: "#/components/schemas/OrderSubmitted" },
        },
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

  // Luana's review of PR #40: after an inconclusive reconciliation these
  // answers leave the order in ERRO_DE_ENVIO, so the client reads the order.
  const submitDescription = (status: number) =>
    (
      submit?.responses?.[String(status)] as
        { description?: string } | undefined
    )?.description ?? "";

  it("describes only the two attempt transitions for a normal expired contract refusal", () => {
    const description = submitDescription(422);
    expect(description).not.toContain("creates no ERP order or history entry");
    expect(description).toMatch(
      /(?:prior|previous|original) status to ENVIANDO and (?:back|from ENVIANDO)/i,
    );
    expect(description).toMatch(
      /no (?:additional|separate) (?:refusal |history )?entry/i,
    );
  });

  it("documents the closing history reason after inconclusive reconciliation", () => {
    expect(submitDescription(422)).toContain(
      "Contrato vencido; o envio anterior não pôde ser confirmado no ERP.",
    );
  });

  it("documents the expired contract example, check order and reconciliation outcome", () => {
    const response = submit?.responses?.["422"] as {
      description: string;
      content: Record<
        string,
        {
          examples: Record<
            string,
            {
              value: {
                codigo: string;
                detail: string;
                contratoVencidoEm?: string;
              };
            }
          >;
        }
      >;
    };
    const example = Object.values(
      response.content["application/problem+json"]?.examples ?? {},
    ).find(({ value }) => value.codigo === "CONTRATO_VENCIDO")?.value;
    expect(example).toMatchObject({
      contratoVencidoEm: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      detail: expect.stringMatching(/contract.*expired/i),
    });
    expect(response.description).toMatch(/CONTRATO_VENCIDO/);
    expect(response.description).toMatch(
      /after[^.]*?(active|CLIENTE_NAO_ATIVO)[^.]*?before[^.]*?credit/i,
    );
    expect(response.description).toMatch(
      /inconclusive[^.]*CONTRATO_VENCIDO[^.]*ERRO_DE_ENVIO/i,
    );
  });

  it("uses the standard English detail documentation for the expired contract refusal", () => {
    const schemas = document.components?.schemas;
    expect(schemas?.OrderExpiredContractProblem).toMatchObject({
      properties: {
        detail: {
          description:
            "English explanation for developers; not for the screen.",
        },
      },
    });
    expect(
      document.paths?.["/pedidos/{id}/enviar"]?.post?.description,
    ).not.toContain("Except for CONTRATO_VENCIDO");
  });

  const expiredContractProblem = () =>
    document.components?.schemas?.OrderExpiredContractProblem as {
      properties: Record<string, { description?: string; example?: string }>;
    };

  it("keeps the shared problem type field on the expired contract refusal", () => {
    const inactive = document.components?.schemas
      ?.OrderInactiveCustomerProblem as {
      properties: Record<string, unknown>;
    };
    expect(expiredContractProblem().properties.type).toEqual(
      inactive.properties.type,
    );
  });

  it("describes the expiry date of the expired contract refusal", () => {
    expect(
      expiredContractProblem().properties.contratoVencidoEm?.description,
    ).toMatch(/latest contract.*renewal/i);
  });

  it("documents the expired contract outcome for an order from ERRO_DE_ENVIO that reconciliation did not find", () => {
    expect(submitDescription(422)).toMatch(
      /CONTRATO_VENCIDO[^.]*ERRO_DE_ENVIO[^.]*RASCUNHO with a new chaveEnvio[^.]*every ERP page without finding it/,
    );
  });

  it("documents that expiry never writes the credit block", () => {
    expect(submitDescription(422)).toMatch(
      /CONTRATO_VENCIDO[^.]*never[^.]*BLOQUEADO_POR_CREDITO/,
    );
  });

  it("names the expired contract problem type after the order problems", () => {
    const examples = (
      submit?.responses?.["422"] as {
        content: Record<
          string,
          { examples: Record<string, { value: { type: string } }> }
        >;
      }
    ).content["application/problem+json"]?.examples;
    expect(examples?.expiredContract?.value.type).toBe(
      "https://distrilux.dev/problems/order-contract-expired",
    );
  });

  it.each([409, 422, 503])(
    "tells the client to read the order status on the %i",
    (status) => {
      expect(submitDescription(status)).toContain(
        "Do not infer the order status from codigo; read the order",
      );
      expect(submitDescription(status)).toContain(
        "ERRO_DE_ENVIO with its items locked",
      );
    },
  );

  it("names every 422 that keeps the order locked after an inconclusive scan", () => {
    expect(submitDescription(422)).toContain(
      "CONTRATO_VENCIDO, CREDITO_INSUFICIENTE, CLIENTE_NAO_ATIVO, and PRODUTO_INDISPONIVEL leave the order in ERRO_DE_ENVIO",
    );
    expect(submitDescription(422)).toContain(
      "only when reconciliation read every ERP page without finding it",
    );
  });

  it("does not promise on the 503 that the ERP has no order", () => {
    expect(submitDescription(503)).not.toContain("nothing was created");
    expect(submitDescription(503)).toContain(
      "This request did not call the ERP create.",
    );
  });

  it("documents divergent ERP items and the missing numeroErp on the 502", () => {
    expect(submitDescription(502)).toContain(
      "whose items differ from the portal order",
    );
    expect(submitDescription(502)).toContain("with no numeroErp");
  });

  // PM review of PR #37 (2026-12-05), with Luana's points of the same day.
  it("tells the client on the 502 that the ERP number may already be saved", () => {
    expect(submitDescription(502)).toContain(
      "after the ERP number was saved, the order is already ENVIADO_AO_ERP with its numeroErp",
    );
    expect(submitDescription(502)).toContain(
      "read the order (GET /pedidos/{id})",
    );
  });

  it("answers a deadline exhausted while reading prices with PRECOS_NAO_CONFERIDOS", () => {
    expect(submitDescription(503)).toContain(
      "PRECOS_NAO_CONFERIDOS: the ERP failed, or the submission deadline was exhausted, while reading the current prices",
    );
    expect(submitDescription(502)).toContain(
      "before the create call answers 503 CREDITO_NAO_CONFERIDO, or PRECOS_NAO_CONFERIDOS while the prices are read",
    );
  });

  it("documents that a stale ENVIANDO is taken over after three minutes", () => {
    expect(submitDescription(409)).toContain(
      "An ENVIANDO order last updated more than three minutes ago is taken over by a new submission, which reconciles it with the ERP first",
    );
  });

  it("defines the fields that a client could read two ways", () => {
    const { schemas } = (
      publishedDocument as {
        components: {
          schemas: Record<
            string,
            { properties: Record<string, { description?: string }> }
          >;
        };
      }
    ).components;
    expect(
      schemas.OrderPricesChangedProblem?.properties.totalAnteriorCentavos
        ?.description,
    ).toBe(
      "With an empty itens list, the totalConfirmadoCentavos that was sent; otherwise the order total before the new prices were saved.",
    );
    const unavailable = schemas.OrderProductUnavailableProblem?.properties
      .produtos as unknown as {
      items: { properties: { produto: { description?: string } } };
    };
    expect(unavailable.items.properties.produto.description).toBe(
      "ERP product code; the label is in descricao. In PRECOS_MUDARAM, produto is the label.",
    );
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

  it("requires the confirmed total and accepts it only as integer cents", () => {
    expect(submitOrderBodySchema.safeParse({}).success).toBe(false);
    expect(submitOrderBodySchema.safeParse(undefined).success).toBe(false);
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
      statusPedido: "ENVIANDO",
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
        schema: { $ref: "#/components/schemas/OrderSubmitted" },
        example: { status: "ENVIADO_AO_ERP", numeroErp: expect.any(String) },
      },
    },
  });
});

const submissionRefusal = {
  type: "https://distrilux.dev/problems/order-contract-expired",
  title: "Unprocessable Content",
  status: 422,
  detail:
    "The customer contract has expired. Renew the contract before submitting the order.",
  instance: "/pedidos/example/enviar",
  requestId: "test-request",
  codigo: "CONTRATO_VENCIDO",
};

describe("expired contract schemas", () => {
  it("requires a nullable expiry date on the order customer schema", () => {
    const customer = {
      id: "019a0000-0000-7000-8000-000000000001",
      codigoErp: "C01",
      razaoSocial: "Example",
      status: "ATIVO",
    };
    const schema = orderSchema.shape.cliente;
    for (const date of [null, "2026-12-07"]) {
      expect(
        schema.safeParse({ ...customer, contratoVencidoEm: date }).success,
      ).toBe(true);
    }
    expect(schema.safeParse(customer).success).toBe(false);
    expect(
      schema.safeParse({ ...customer, contratoVencidoEm: "2026-02-30" })
        .success,
    ).toBe(false);
  });

  it("requires a valid expiry date in the runtime 422 schema", () => {
    expect(
      orderExpiredContractProblemSchema.safeParse({
        ...submissionRefusal,
        contratoVencidoEm: "2026-12-07",
      }).success,
    ).toBe(true);
    for (const value of [undefined, null, "2026-02-30"]) {
      expect(
        orderExpiredContractProblemSchema.safeParse({
          ...submissionRefusal,
          contratoVencidoEm: value,
        }).success,
      ).toBe(false);
    }
  });
});

describe("published openapi.json", () => {
  const validatorAt = publishedValidator();

  it.each([
    ["customer profile", ["components", "schemas", "CustomerProfile"]],
    [
      "order customer",
      ["components", "schemas", "Order", "properties", "cliente"],
    ],
  ] as const)(
    "publishes the required nullable expiry date on the %s",
    (_, path) => {
      const field = "contratoVencidoEm";
      let parent = publishedDocument;
      for (const part of path) parent = parent[part] as Record<string, unknown>;
      expect(parent.required).toContain(field);
      const validate = validatorAt([...path, "properties", field]);
      expect(validate(null)).toBe(true);
      expect(validate("2026-12-07")).toBe(true);
      expect(validate("07/12/2026")).toBe(false);
    },
  );

  it("publishes the expired contract refusal with a required date at the submission endpoint", () => {
    const validate = validatorAt([
      "paths",
      "/pedidos/{id}/enviar",
      "post",
      "responses",
      "422",
      "content",
      "application/problem+json",
      "schema",
    ]);
    expect(
      validate({ ...submissionRefusal, contratoVencidoEm: "2026-12-07" }),
    ).toBe(true);
    for (const value of [undefined, null, "07/12/2026"]) {
      expect(validate({ ...submissionRefusal, contratoVencidoEm: value })).toBe(
        false,
      );
    }
  });

  it("validates every published example against the schema it documents", () => {
    const examples = publishedExamples(publishedDocument);
    const failures = examples
      .map((example) => {
        const validate = validatorAt(example.schema);
        return validate(example.value)
          ? null
          : { where: example.where, errors: validate.errors };
      })
      .filter(Boolean);

    expect(examples.length).toBeGreaterThan(10);
    expect(failures).toEqual([]);
  });

  it("accepts a sent order as OrderSubmitted and refuses the wrong ones", () => {
    const validate = validatorAt(["components", "schemas", "OrderSubmitted"]);
    const sent = (
      submitResponse200() as {
        content: { "application/json": { example: Record<string, unknown> } };
      }
    ).content["application/json"].example;

    expect(validate(sent)).toBe(true);
    for (const wrong of [
      { ...sent, status: "RASCUNHO" },
      { ...sent, numeroErp: null },
      { ...sent, numeroErp: "" },
      { ...sent, extra: true },
    ]) {
      expect(validate(wrong)).toBe(false);
    }
  });
});

function submitResponse200() {
  return (
    publishedDocument as {
      paths: Record<
        string,
        { post: { responses: Record<string, unknown> } } | undefined
      >;
    }
  ).paths["/pedidos/{id}/enviar"]?.post.responses["200"];
}

describe("order submission review corrections", () => {
  const submit = createOpenApiDocument().paths?.["/pedidos/{id}/enviar"]?.post;
  const problem = {
    type: "https://distrilux.dev/problems/example",
    title: "Example",
    detail: "Example detail.",
    instance: "/pedidos/example/enviar",
    requestId: "test-request",
  };
  const description = (status: string) =>
    (submit?.responses?.[status] as { description?: string } | undefined)
      ?.description ?? "";

  it("publishes an ERP rejection pattern that matches the example and refuses an uppercase start", () => {
    const published = JSON.parse(
      readFileSync(new URL("../../../openapi.json", import.meta.url), "utf8"),
    ) as {
      components: {
        schemas: Record<
          string,
          { properties: Record<string, { pattern: string; example: string }> }
        >;
      };
    };
    const motivo =
      published.components.schemas.OrderErpRejectedProblem?.properties.motivo;
    if (!motivo) throw new Error("motivo is not published.");
    const pattern = new RegExp(motivo.pattern);

    expect(pattern.test(motivo.example)).toBe(true);
    expect(pattern.test("produto Cabo Flexível indisponível")).toBe(true);
    expect(pattern.test("Produto indisponível")).toBe(false);
  });

  it("requires the submission body", () => {
    expect(submit?.requestBody).toMatchObject({ required: true });
    const examples = (
      submit?.requestBody as
        { content?: Record<string, { examples?: object }> } | undefined
    )?.content?.["application/json"]?.examples;
    for (const example of Object.values(examples ?? {})) {
      expect(
        submitOrderBodySchema.safeParse((example as { value: unknown }).value)
          .success,
      ).toBe(true);
    }
  });

  it("accepts only a sent order with its ERP number as success", () => {
    const sent = orderSubmittedSchema.parse(
      (
        submit?.responses?.["200"] as {
          content: { "application/json": { example: object } };
        }
      ).content["application/json"].example,
    );
    expect(
      orderSubmittedSchema.safeParse({ ...sent, status: "RASCUNHO" }).success,
    ).toBe(false);
    expect(
      orderSubmittedSchema.safeParse({ ...sent, numeroErp: null }).success,
    ).toBe(false);
  });

  it("publishes PRECOS_NAO_CONFERIDOS as a 503 without extra fields", () => {
    const payload = {
      ...problem,
      status: 503,
      codigo: "PRECOS_NAO_CONFERIDOS",
    };
    expect(orderPricesUnavailableProblemSchema.safeParse(payload).success).toBe(
      true,
    );
    expect(
      orderPricesUnavailableProblemSchema.safeParse({ ...payload, itens: [] })
        .success,
    ).toBe(false);
    expect(description("503")).toContain("PRECOS_NAO_CONFERIDOS");
    expect(JSON.stringify(submit?.responses?.["503"])).toContain(
      '"codigo":"PRECOS_NAO_CONFERIDOS"',
    );
  });

  it("publishes PRODUTO_INDISPONIVEL as a 422 naming the products to remove", () => {
    const payload = {
      ...problem,
      status: 422,
      codigo: "PRODUTO_INDISPONIVEL",
      produtos: [{ produto: "P9001", descricao: "Cabo flexível" }],
    };
    expect(
      orderProductUnavailableProblemSchema.safeParse(payload).success,
    ).toBe(true);
    expect(
      orderProductUnavailableProblemSchema.safeParse({
        ...payload,
        produtos: [],
      }).success,
    ).toBe(false);
    expect(description("422")).toContain("PRODUTO_INDISPONIVEL");
    expect(description("422")).toMatch(/ERRO_DE_ENVIO.*RASCUNHO.*chaveEnvio/);
    expect(JSON.stringify(submit?.responses?.["422"])).toContain(
      '"codigo":"PRODUTO_INDISPONIVEL"',
    );
  });

  it("publishes PEDIDO_SEM_ITENS as a 422 without extra fields", () => {
    const payload = { ...problem, status: 422, codigo: "PEDIDO_SEM_ITENS" };
    const validatePublished = publishedValidator()([
      "components",
      "schemas",
      "OrderEmptyProblem",
    ]);

    expect(orderEmptyProblemSchema.safeParse(payload).success).toBe(true);
    expect(validatePublished(payload)).toBe(true);
    for (const wrong of [
      { ...payload, itens: [] },
      { ...payload, statusPedido: "RASCUNHO" },
      { ...payload, status: 409 },
    ]) {
      expect(orderEmptyProblemSchema.safeParse(wrong).success).toBe(false);
      expect(validatePublished(wrong)).toBe(false);
    }
    expect(JSON.stringify(submit?.responses?.["422"])).toContain(
      '"codigo":"PEDIDO_SEM_ITENS"',
    );
  });

  it("checks an order without items after the status and before the lock", () => {
    const text = description("422");

    expect(text).toMatch(
      /^CREDITO_INSUFICIENTE, CLIENTE_NAO_ATIVO, CONTRATO_VENCIDO, ERP_RECUSOU, PRODUTO_INDISPONIVEL, or PEDIDO_SEM_ITENS\./,
    );
    expect(text).toMatch(
      /PEDIDO_SEM_ITENS: .*after the status is resolved and before the lock is acquired/,
    );
    expect(text).toMatch(
      /only RASCUNHO, BLOQUEADO_POR_CREDITO, and ERRO_DE_ENVIO.*stays in its status/,
    );
    expect(text).toMatch(
      /ENVIADO_AO_ERP still answers 200, ENVIANDO JA_EM_ENVIO, and AGUARDANDO_FINANCEIRO, APROVADO, and RECUSADO ENVIO_NAO_PERMITIDO/,
    );
  });

  it("answers an exceeded deadline with 502 only after the ERP create call", () => {
    expect(description("502")).toMatch(
      /deadline exceeded after the ERP create call/,
    );
    // No deadline without saying on which side of the create call it is.
    expect(description("502")).not.toMatch(
      /deadline exceeded(?! (after|before) the)/,
    );
    expect(description("502")).toMatch(
      /before the create call.*503 CREDITO_NAO_CONFERIDO/,
    );
    expect(description("503")).toMatch(/deadline.*before the ERP create call/);
  });

  it("documents the price check against the confirmed total and what skips it", () => {
    expect(description("409")).toMatch(
      /totalConfirmadoCentavos.*saves the new prices/,
    );
    expect(description("409")).toMatch(
      /reconciliation and an already-sent order skip the price check/i,
    );
  });

  it("answers every order status exactly once", () => {
    const statuses = Object.values(StatusPedido);
    for (const statusPedido of statuses) {
      const outcomes = [
        (SUBMISSION_LOCK_STATUSES as readonly string[]).includes(statusPedido),
        orderAlreadySendingProblemSchema.safeParse({
          ...problem,
          status: 409,
          codigo: "JA_EM_ENVIO",
          statusPedido,
        }).success,
        orderSubmissionNotAllowedProblemSchema.safeParse({
          ...problem,
          status: 409,
          codigo: "ENVIO_NAO_PERMITIDO",
          statusPedido,
        }).success,
        orderSubmittedSchema.shape.status.safeParse(statusPedido).success,
      ].filter(Boolean);
      expect({ statusPedido, outcomes: outcomes.length }).toEqual({
        statusPedido,
        outcomes: 1,
      });
    }
    expect([...SUBMISSION_LOCK_STATUSES].sort()).toEqual([
      "BLOQUEADO_POR_CREDITO",
      "ERRO_DE_ENVIO",
      "RASCUNHO",
    ]);
    expect(description("409")).toContain("ENVIO_NAO_PERMITIDO");
    expect(JSON.stringify(submit?.responses?.["409"])).toContain(
      '"codigo":"ENVIO_NAO_PERMITIDO"',
    );
  });
});

describe("problem types of opening a draft from a document", () => {
  const document = createOpenApiDocument();

  it("publishes one type URI per document code, from the shared table", () => {
    const responses = document.paths?.["/pedidos"]?.post?.responses ?? {};
    const examples = [409, 422].flatMap((status) =>
      Object.values(
        (
          responses[String(status)] as {
            content: {
              "application/problem+json": {
                examples: Record<
                  string,
                  { value: { type: string; codigo: string } }
                >;
              };
            };
          }
        ).content["application/problem+json"].examples,
      ).map(({ value }) => value),
    );

    for (const { type, codigo } of examples) {
      expect(type).toBe(
        OPEN_DRAFT_PROBLEM_TYPES[
          codigo as keyof typeof OPEN_DRAFT_PROBLEM_TYPES
        ],
      );
    }
  });
});
