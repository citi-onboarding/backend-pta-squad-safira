import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  isReferenceObject,
  type MediaTypeObject,
  type OpenAPIObject,
  type OperationObject,
  type ParameterObject,
  type ResponseObject,
} from "openapi3-ts/oas31";
import { describe, expect, it } from "vitest";
import { ZodType } from "zod";

import * as schemas from "./contracts.schemas.js";

const document = JSON.parse(
  readFileSync(new URL("../../../openapi.json", import.meta.url), "utf8"),
) as OpenAPIObject;
const runtimeSchemas: Record<string, unknown> = schemas;
const accessErrors = ["400", "401", "403"];
const createProblemStatuses = ["409", "422"];

function runtimeSchema(name: string): ZodType {
  const schema = runtimeSchemas[name];
  assert(schema instanceof ZodType, `Missing runtime schema: ${name}`);
  return schema;
}

function publishedExamples(
  source: MediaTypeObject | ParameterObject,
): unknown[] {
  const schema = source.schema?.$ref
    ? document.components?.schemas?.[
        source.schema.$ref.replace("#/components/schemas/", "")
      ]
    : source.schema;
  const examples: unknown[] = [
    ...("example" in source ? [source.example] : []),
    ...(schema && "example" in schema ? [schema.example] : []),
    ...(schema && "examples" in schema ? (schema.examples ?? []) : []),
  ];

  for (const [name, example] of Object.entries(source.examples ?? {})) {
    const published = isReferenceObject(example)
      ? document.components?.examples?.[
          example.$ref.replace("#/components/examples/", "")
        ]
      : example;
    assert(published && "value" in published, `Missing example value: ${name}`);
    examples.push(published.value);
  }

  return examples;
}

function expectParameters(
  operation: OperationObject,
  expected: Pick<ParameterObject, "name" | "in" | "required">[],
  schemaName: string,
) {
  const params = (operation.parameters ?? []).map((parameter) => {
    assert(!isReferenceObject(parameter), "Expected a generated parameter");
    return parameter;
  });
  expect(
    params.map(({ name, in: location, required }) => ({
      name,
      in: location,
      required: required ?? false,
    })),
  ).toEqual(expected);

  const schema = runtimeSchema(schemaName);
  for (const parameter of params) {
    expect(parameter.schema).toBeDefined();
    for (const example of publishedExamples(parameter)) {
      expect(
        schema.safeParse({ [parameter.name]: example }).success,
        parameter.name,
      ).toBe(true);
    }
  }
}

function expectContent(
  media: MediaTypeObject | undefined,
  schemaName: string,
  componentName: string,
  label: string,
  requireExample: boolean,
) {
  assert(media?.schema, `Missing OpenAPI schema: ${label}`);
  expect(media.schema.$ref, label).toBe(
    `#/components/schemas/${componentName}`,
  );
  const examples = publishedExamples(media);
  if (requireExample) expect(examples.length, label).toBeGreaterThan(0);

  const schema = runtimeSchema(schemaName);
  for (const [index, example] of examples.entries()) {
    const result = schema.safeParse(example);
    expect(result.success, `${label} example ${index + 1}`).toBe(true);
  }
  return examples;
}

function expectResponses(
  operation: OperationObject,
  successCode: "200" | "201",
  successSchema: string,
  successComponent: string,
  errorCodes: string[],
  additionalErrorStatuses: string[] = [],
) {
  const responses = operation.responses;
  expect(Object.keys(responses ?? {}).sort()).toEqual([
    successCode,
    ...errorCodes,
    ...additionalErrorStatuses,
  ]);

  for (const status of errorCodes) {
    const problem: ResponseObject | undefined = responses?.[status];
    expectContent(
      problem?.content?.["application/problem+json"],
      "contractProblemSchema",
      "ContractProblem",
      `response ${status}`,
      false,
    );
  }

  const success: ResponseObject | undefined = responses?.[successCode];
  return expectContent(
    success?.content?.["application/json"],
    successSchema,
    successComponent,
    `response ${successCode}`,
    true,
  );
}

describe("contracts OpenAPI contract", () => {
  const contracts = document.paths?.["/contratos"];
  const contractById = document.paths?.["/contratos/{id}"];

  it("publishes GET /contratos with its filters, responses, and valid examples", () => {
    const list = contracts?.get;
    assert(list, "GET /contratos is missing from openapi.json");
    expectParameters(
      list,
      [
        { name: "situacao", in: "query", required: false },
        { name: "clienteId", in: "query", required: false },
      ],
      "contractsQuerySchema",
    );
    const examples = expectResponses(
      list,
      "200",
      "contractListSchema",
      "ContractList",
      accessErrors,
    );
    for (const example of examples) {
      const { contratos } = example as { contratos: unknown[] };
      for (const item of contratos) {
        expect(
          item,
          "List example item must include boolean temAditivo",
        ).toHaveProperty("temAditivo", expect.any(Boolean));
      }
    }
  });

  it("publishes GET /contratos/{id} with its path parameter, responses, and valid examples", () => {
    const detail = contractById?.get;
    assert(detail, "GET /contratos/{id} is missing from openapi.json");
    expectParameters(
      detail,
      [{ name: "id", in: "path", required: true }],
      "contractIdSchema",
    );
    expectResponses(detail, "200", "contractDetailSchema", "ContractDetail", [
      ...accessErrors,
      "404",
    ]);
  });

  // E03: marking a contract notice as handled.
  it("publishes POST /contratos/{id}/aviso-tratado with the detail and the notice problem", () => {
    const handled = document.paths?.["/contratos/{id}/aviso-tratado"]?.post;
    assert(
      handled,
      "POST /contratos/{id}/aviso-tratado is missing from openapi.json",
    );
    expectParameters(
      handled,
      [{ name: "id", in: "path", required: true }],
      "contractIdSchema",
    );
    expectResponses(
      handled,
      "200",
      "contractDetailSchema",
      "ContractDetail",
      [...accessErrors, "404"],
      ["409"],
    );
    const conflict: ResponseObject | undefined = handled.responses?.["409"];
    const examples = expectContent(
      conflict?.content?.["application/problem+json"],
      "contractNoticeProblemSchema",
      "ContractNoticeProblem",
      "response 409",
      true,
    );
    expect(
      examples.map((example) => (example as { codigo: string }).codigo),
    ).toEqual(
      expect.arrayContaining(["AVISO_JA_TRATADO", "CONTRATO_SEM_AVISO"]),
    );
  });

  it("publishes the optional empty JSON body of POST /contratos/{id}/aviso-tratado", () => {
    const handled = document.paths?.["/contratos/{id}/aviso-tratado"]?.post;
    const body = handled?.requestBody;
    assert(body && !isReferenceObject(body), "The request body is missing");
    expect(body.required ?? false).toBe(false);
    assert(body.content["application/json"]?.schema, "No JSON body schema");
    const schema = runtimeSchema("markNoticeHandledBodySchema");
    expect(schema.safeParse({}).success).toBe(true);
    expect(schema.safeParse({ avisoTratadoEm: "x" }).success).toBe(false);
  });

  it("publishes who handled the notice and when in the list item", () => {
    const item = document.components?.schemas?.ContractListItem;
    assert(item && !isReferenceObject(item), "ContractListItem is missing");
    expect(item.required).toEqual(
      expect.arrayContaining(["avisoTratadoEm", "avisoTratadoPorNome"]),
    );
    expect(item.properties).toHaveProperty("avisoTratadoPorNome");
    expect(JSON.stringify(item.properties?.avisoTratadoEm)).toContain(
      "date-time",
    );
  });

  // IA-04: the implementation confirms the document, so the published text
  // describes it as live, without the contract PR's "until" wording.
  it("describes the document confirmation as live", () => {
    const create = contracts?.post;
    assert(create, "POST /contratos is missing from openapi.json");
    const conflict = create.responses?.["409"];
    const unprocessable = create.responses?.["422"];
    assert(conflict && !isReferenceObject(conflict), "Missing 409");
    assert(unprocessable && !isReferenceObject(unprocessable), "Missing 422");
    const problem = document.components?.schemas?.ContractCreateProblem;
    assert(
      problem && !isReferenceObject(problem),
      "Missing ContractCreateProblem component",
    );
    const codigo = problem.properties?.codigo;
    assert(codigo && !isReferenceObject(codigo), "Missing codigo");

    expect(create.description).toMatch(
      /it is marked CONFIRMADO, with the signed-in manager and the time, in the same transaction/i,
    );
    expect(conflict.description).toMatch(/DOCUMENTO_JA_CONFIRMADO: /);
    expect(unprocessable.description).toMatch(/DOCUMENTO_INVALIDO: /);
    for (const text of [
      create.description,
      conflict.description,
      unprocessable.description,
      codigo.description,
    ]) {
      expect(text).not.toMatch(/IA-04 implementation/i);
    }
  });

  it("publishes POST /contratos with valid examples and the shared detail response schema", () => {
    const create = contracts?.post;
    assert(create, "POST /contratos is missing from openapi.json");
    const body = create.requestBody;
    assert(
      body && !isReferenceObject(body),
      "Missing POST /contratos request body",
    );
    expect(body.required).toBe(true);
    expectContent(
      body.content["application/json"],
      "createContractBodySchema",
      "CreateContract",
      "request body",
      true,
    );
    expectResponses(
      create,
      "201",
      "contractDetailSchema",
      "ContractDetail",
      accessErrors,
      createProblemStatuses,
    );
  });

  it.each(createProblemStatuses)(
    "publishes POST /contratos %s with ContractCreateProblem",
    (status) => {
      const response: ResponseObject | undefined =
        contracts?.post?.responses?.[status];
      expectContent(
        response?.content?.["application/problem+json"],
        "contractCreateProblemSchema",
        "ContractCreateProblem",
        `response ${status}`,
        false,
      );
    },
  );

  it("publishes the contract creation problem codes as an enum", () => {
    const problem = document.components?.schemas?.ContractCreateProblem;
    assert(
      problem && !isReferenceObject(problem),
      "Missing ContractCreateProblem component",
    );
    expect(problem.properties?.codigo).toMatchObject({
      type: "string",
      enum: [
        "CONTRATO_JA_CADASTRADO",
        "CLIENTE_NAO_ENCONTRADO",
        "DOCUMENTO_NAO_ENCONTRADO",
        "DOCUMENTO_JA_CONFIRMADO",
        "DOCUMENTO_INVALIDO",
      ],
    });
    expect(problem.required).toContain("codigo");
  });

  it("publishes the POST numeric limits and describes the end date constraint", () => {
    const createSchema = document.components?.schemas?.CreateContract;
    assert(
      createSchema && !isReferenceObject(createSchema),
      "Missing CreateContract component",
    );
    expect(createSchema.properties).toMatchObject({
      avisoPrevioDias: { minimum: 0, maximum: 3650 },
      antecedenciaAvisoDias: { minimum: 30, maximum: 3650, default: 30 },
      prazoPagamentoDias: { minimum: 0, maximum: 2_147_483_647 },
      volumeMinimoCentavos: { minimum: 0, maximum: 2_147_483_647 },
      fim: { description: expect.stringContaining("inicio") },
    });
  });
});
