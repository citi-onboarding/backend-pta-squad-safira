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
