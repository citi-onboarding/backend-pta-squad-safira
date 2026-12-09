import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  isReferenceObject,
  type OpenAPIObject,
  type OperationObject,
  type ReferenceObject,
  type SchemaObject,
} from "openapi3-ts/oas31";
import { describe, expect, it } from "vitest";

const document = JSON.parse(
  readFileSync(new URL("../../../openapi.json", import.meta.url), "utf8"),
) as OpenAPIObject;

const operations = [
  {
    method: "post",
    path: "/triagem",
    statuses: ["201", "400", "401", "403", "422", "503"],
  },
  {
    method: "get",
    path: "/triagem/{id}",
    statuses: ["200", "400", "401", "403", "404"],
  },
  {
    method: "get",
    path: "/triagem/{id}/arquivo",
    statuses: ["200", "400", "401", "403", "404"],
  },
  {
    method: "put",
    path: "/triagem/{id}/cliente",
    statuses: ["200", "400", "401", "403", "404", "409", "422"],
  },
  {
    method: "post",
    path: "/triagem/{id}/descartar",
    statuses: ["200", "400", "401", "403", "404", "409"],
  },
] as const;

function operation(method: "get" | "post" | "put", path: string) {
  const entry = document.paths?.[path]?.[method];
  assert(entry, `${method.toUpperCase()} ${path} is missing from openapi.json`);
  return entry;
}

function definition(schema: SchemaObject | ReferenceObject | undefined) {
  const value =
    schema && isReferenceObject(schema)
      ? document.components?.schemas?.[
          schema.$ref.replace("#/components/schemas/", "")
        ]
      : schema;
  assert(value && !isReferenceObject(value), "Missing OpenAPI schema");
  return value;
}

function requestSchema(entry: OperationObject, mediaType: string) {
  const body = entry.requestBody;
  assert(body && !isReferenceObject(body), "Missing request body");
  expect(body.required).toBe(true);
  return definition(body.content[mediaType]?.schema);
}

function expectProblemCodes(
  entry: OperationObject,
  status: string,
  expectedCodes: string[],
) {
  const schema = definition(
    entry.responses?.[status]?.content?.["application/problem+json"]?.schema,
  );
  const variants = schema.oneOf ?? schema.anyOf ?? [schema];
  const codes = variants.flatMap((variant) => {
    const problem = definition(variant);
    expect(problem.required).toContain("codigo");
    const code = definition(problem.properties?.codigo);
    const values: unknown[] = code.enum ?? [code.const];
    assert(values.every((value) => typeof value === "string"));
    return values;
  });

  expect(codes.sort()).toEqual([...expectedCodes].sort());
}

const terminalConflicts = [
  "DOCUMENTO_JA_CONFIRMADO",
  "DOCUMENTO_JA_DESCARTADO",
];

describe("triage OpenAPI contract", () => {
  it("requires the complete result fields without a presentation error field", () => {
    const result = definition(document.components?.schemas?.TriageResult);
    const resultFields = [
      "id",
      "arquivo",
      "enviadoEm",
      "situacao",
      "tipo",
      "motivo",
      "identificacao",
      "cnpjNoDocumento",
      "nomeNoDocumento",
      "cliente",
      "candidatos",
      "observacoes",
      "alertas",
      "passos",
      "pedido",
      "contrato",
    ].sort();

    for (const variant of result.oneOf ?? result.anyOf ?? [result]) {
      const schema = definition(variant);
      expect(Object.keys(schema.properties ?? {}).sort()).toEqual(resultFields);
      expect([...(schema.required ?? [])].sort()).toEqual(resultFields);
    }
  });

  // IA-04: the contract proposal for FRONT-08 and the review form.
  it("publishes the nullable contract proposal with its excerpts and alerts", () => {
    const result = definition(document.components?.schemas?.TriageResult);
    for (const variant of result.oneOf ?? result.anyOf ?? [result]) {
      const contrato = definition(definition(variant).properties?.contrato);

      expect(contrato.description).toBe(
        "null when the document is not CONTRATO or the triage is ERRO",
      );
      expect(JSON.stringify(contrato)).toContain('"null"');
    }

    const contract = definition(document.components?.schemas?.TriageContract);
    expect([...(contract.required ?? [])].sort()).toEqual(
      [
        "numero",
        "cliente",
        "inicio",
        "fim",
        "fimCalculadoPelaVigencia",
        "avisoPrevioDias",
        "renovacaoAutomatica",
        "prazoPagamentoDias",
        "prazoPagamentoNoDocumento",
        "volumeMinimoCentavos",
        "temAditivo",
        "antecedenciaAvisoDias",
        "dataLimiteAviso",
        "trechos",
        "alertas",
      ].sort(),
    );
    expect(JSON.stringify(contract)).toContain("CONTRATO_JA_CADASTRADO");
    expect(JSON.stringify(contract)).toContain("CONTRATO_LIDO_JA_TERMINOU");
    expect(JSON.stringify(contract)).toContain("PRAZO_DE_PAGAMENTO_A_CONFERIR");
  });

  it("publishes the nullable purchase order and the exact roll message", () => {
    const result = definition(document.components?.schemas?.TriageResult);
    for (const variant of result.oneOf ?? result.anyOf ?? [result]) {
      const pedido = definition(definition(variant).properties?.pedido);

      expect(pedido.description).toBe(
        "null when the document is not PEDIDO or the triage is ERRO",
      );
      expect(JSON.stringify(pedido)).toContain('"null"');
    }

    const order = definition(document.components?.schemas?.TriageOrder);
    expect(order.required).toEqual([
      "itens",
      "alertas",
      "totalErpCentavos",
      "limiteDisponivelCentavos",
      "temItemNoCatalogo",
    ]);
    expect(definition(order.properties?.limiteDisponivelCentavos).type).toEqual(
      ["integer", "null"],
    );
    expect(definition(order.properties?.temItemNoCatalogo).type).toBe(
      "boolean",
    );

    const item = definition(definition(order.properties?.itens).items);
    expect(definition(item.properties?.situacao).enum).toEqual([
      "CONFERIDO",
      "REVISAR_UNIDADE",
      "SEM_CORRESPONDENCIA",
      "CONFIRMAR_SOMA",
    ]);
    const conversion = definition(item.properties?.conversaoRolos);
    expect(conversion.type).toEqual(["object", "null"]);
    expect(conversion.required).toEqual([
      "metrosPedidos",
      "metrosPorRolo",
      "rolos",
    ]);
    expect(conversion.description).toContain(
      "Cliente pediu {n} m: {r} rolos de {m} m (arredondado para cima). Avise o cliente.",
    );
  });

  it("shows all four item states, the rolled cable, and registry alerts in the result example", () => {
    const response = operation("get", "/triagem/{id}").responses?.["200"];
    expect(response?.content?.["application/json"]?.example).toMatchObject({
      alertas: expect.arrayContaining([
        {
          categoria: "CONTRATO_VENCIDO",
          detalhe:
            "O contrato do cliente venceu em 30/11/2026. O pedido não pode ser enviado até a renovação do contrato.",
        },
      ]),
      pedido: {
        itens: expect.arrayContaining([
          expect.objectContaining({ situacao: "CONFERIDO" }),
          expect.objectContaining({
            situacao: "REVISAR_UNIDADE",
            quantidade: null,
            conversaoRolos: {
              metrosPedidos: 250,
              metrosPorRolo: 100,
              rolos: 3,
            },
          }),
          expect.objectContaining({
            situacao: "SEM_CORRESPONDENCIA",
            produto: null,
          }),
          expect.objectContaining({ situacao: "CONFIRMAR_SOMA" }),
        ]),
        alertas: expect.arrayContaining(
          [
            "TOTAL_ACIMA_DO_LIMITE",
            "TITULOS_VENCIDOS",
            "PRODUTO_INATIVO",
            "PRECO_DIFERENTE_DO_ERP",
          ].map((categoria) => expect.objectContaining({ categoria })),
        ),
      },
    });
  });

  it.each(operations)(
    "publishes $method $path with its status codes and shared 403",
    ({ method, path, statuses }) => {
      const entry = operation(method, path);
      expect(Object.keys(entry.responses ?? {}).sort()).toEqual(statuses);

      const forbidden = definition(
        entry.responses?.["403"]?.content?.["application/problem+json"]?.schema,
      );
      expect(forbidden.properties).not.toHaveProperty("codigo");
      expect(forbidden.required).toContain("status");

      if (path.includes("{id}")) {
        expect(entry.parameters).toContainEqual(
          expect.objectContaining({
            name: "id",
            in: "path",
            required: true,
            schema: expect.objectContaining({ type: "string", format: "uuid" }),
          }),
        );
      }
    },
  );

  it("requires the multipart file and makes the indicated customer optional", () => {
    const upload = operation("post", "/triagem");
    const body = requestSchema(upload, "multipart/form-data");

    expect(body.required).toEqual(["arquivo"]);
    expect(definition(body.properties?.arquivo)).toMatchObject({
      type: "string",
      format: "binary",
    });
    expect(definition(body.properties?.clienteId)).toMatchObject({
      type: "string",
      format: "uuid",
    });
    expectProblemCodes(upload, "422", ["CLIENTE_NAO_ENCONTRADO"]);
    expectProblemCodes(upload, "503", ["IA_INDISPONIVEL"]);
  });

  it.each([
    ["post", "/triagem", "201"],
    ["get", "/triagem/{id}", "200"],
    ["put", "/triagem/{id}/cliente", "200"],
    ["post", "/triagem/{id}/descartar", "200"],
  ] as const)("shares TriageResult for %s %s", (method, path, status) => {
    const response = operation(method, path).responses?.[status];
    expect(response?.content?.["application/json"]?.schema).toMatchObject({
      $ref: "#/components/schemas/TriageResult",
    });
  });

  it("serves the PDF inline and distinguishes both download 404 codes", () => {
    const download = operation("get", "/triagem/{id}/arquivo");
    const response = download.responses?.["200"];
    expect(
      definition(response?.content?.["application/pdf"]?.schema),
    ).toMatchObject({ type: "string", format: "binary" });
    expect(
      JSON.stringify(response?.headers?.["Content-Disposition"]),
    ).toContain("inline");
    expectProblemCodes(download, "404", [
      "TRIAGEM_NAO_ENCONTRADA",
      "ARQUIVO_NAO_GUARDADO",
    ]);
  });

  it("documents a missing or hidden triage when opening a result", () => {
    expectProblemCodes(operation("get", "/triagem/{id}"), "404", [
      "TRIAGEM_NAO_ENCONTRADA",
    ]);
  });

  it("requires the selected customer UUID and documents selection errors", () => {
    const select = operation("put", "/triagem/{id}/cliente");
    const body = requestSchema(select, "application/json");

    expect(body.required).toEqual(["clienteId"]);
    expect(definition(body.properties?.clienteId)).toMatchObject({
      type: "string",
      format: "uuid",
    });
    expectProblemCodes(select, "404", ["TRIAGEM_NAO_ENCONTRADA"]);
    expectProblemCodes(select, "409", [
      ...terminalConflicts,
      "DOCUMENTO_EM_ERRO",
    ]);
    expectProblemCodes(select, "422", ["CLIENTE_NAO_ENCONTRADO"]);
  });

  it("documents discard conflicts for confirmed and discarded documents", () => {
    const discard = operation("post", "/triagem/{id}/descartar");
    expectProblemCodes(discard, "404", ["TRIAGEM_NAO_ENCONTRADA"]);
    expectProblemCodes(discard, "409", terminalConflicts);
  });
});
