import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { Ajv2020 } from "ajv/dist/2020.js";
import {
  isReferenceObject,
  type MediaTypeObject,
  type OpenAPIObject,
  type ResponseObject,
} from "openapi3-ts/oas31";
import { describe, expect, it } from "vitest";
import { ZodType } from "zod";

import * as schemas from "./users.schemas.js";

const document = JSON.parse(
  readFileSync(new URL("../../../openapi.json", import.meta.url), "utf8"),
) as OpenAPIObject;
const runtimeSchemas: Record<string, unknown> = schemas;
const userProblemRef = "#/components/schemas/UserProblem";
const problemMediaType = "application/problem+json";
const validationProblemType = "https://distrilux.dev/problems/validation-error";

const problemCases = {
  EMAIL_JA_CADASTRADO: {
    status: 409,
    type: "https://distrilux.dev/problems/email-already-registered",
  },
  VENDEDOR_JA_LIGADO: {
    status: 409,
    type: "https://distrilux.dev/problems/salesperson-already-linked",
  },
  ULTIMO_ADMINISTRADOR: {
    status: 409,
    type: "https://distrilux.dev/problems/last-administrator",
  },
  VENDEDOR_DESCONHECIDO: {
    status: 422,
    type: "https://distrilux.dev/problems/unknown-salesperson",
  },
  VENDEDOR_SEM_CODIGO: {
    status: 400,
    type: "https://distrilux.dev/problems/salesperson-code-required",
  },
} as const;

type ProblemCode = keyof typeof problemCases;

const create = document.paths?.["/users"]?.post;
const update = document.paths?.["/users/{id}"]?.patch;

function runtimeSchema(name: string): ZodType {
  const schema = runtimeSchemas[name];
  assert(schema instanceof ZodType, `Missing runtime schema: ${name}`);
  return schema;
}

function responseMedia(
  response: ResponseObject | undefined,
  mediaType: string,
  label: string,
) {
  const media = response?.content?.[mediaType];
  assert(media?.schema, `Missing OpenAPI schema: ${label}`);
  return { media, schema: media.schema };
}

function expectPublishedExamples(media: MediaTypeObject, label: string) {
  const examples: unknown[] = "example" in media ? [media.example] : [];
  for (const [name, entry] of Object.entries(media.examples ?? {})) {
    const example = isReferenceObject(entry)
      ? document.components?.examples?.[
          entry.$ref.replace("#/components/examples/", "")
        ]
      : entry;
    assert(example && "value" in example, `Missing example: ${label} ${name}`);
    examples.push(example.value);
  }
  expect(examples.length, label).toBeGreaterThan(0);

  const ajv = new Ajv2020({ strict: false, allErrors: true });
  ajv.addFormat(
    "uuid",
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  );
  ajv.addFormat("uri", /^[a-z][a-z0-9+.-]*:\S+$/i);
  const validate = ajv.compile({
    ...media.schema,
    components: document.components,
  });
  for (const [index, example] of examples.entries()) {
    expect(validate(example), `${label} example ${index + 1}`).toBe(true);
  }
  return examples;
}

function carriesCode(example: unknown) {
  return typeof example === "object" && example !== null && "codigo" in example;
}

function expectCodedExamples(
  examples: unknown[],
  codes: readonly ProblemCode[],
  label: string,
) {
  const schema = runtimeSchema("userProblemSchema");
  const problems = examples.map((example) => {
    const parsed = schema.safeParse(example);
    assert(parsed.success, `Invalid UserProblem example: ${label}`);
    return parsed.data;
  });

  expect(problems).toEqual(
    expect.arrayContaining(
      codes.map((codigo) =>
        expect.objectContaining({ codigo, ...problemCases[codigo] }),
      ),
    ),
  );
}

describe("users OpenAPI contract", () => {
  it("publishes the ERP salesperson list with administrator access and a valid example", () => {
    const list = document.paths?.["/users/vendedores-erp"]?.get;
    assert(list, "GET /users/vendedores-erp is missing from openapi.json");
    expect(Object.keys(list.responses ?? {}).sort()).toEqual([
      "200",
      "401",
      "403",
    ]);
    const label = "GET /users/vendedores-erp 200";
    const { media, schema } = responseMedia(
      list.responses?.["200"],
      "application/json",
      label,
    );
    expect(schema).toMatchObject({
      type: "array",
      items: { $ref: "#/components/schemas/ErpSalesperson" },
    });
    const examples = expectPublishedExamples(media, label);
    const listSchema = runtimeSchema("erpSalespeopleSchema");
    for (const example of examples) {
      expect(listSchema.safeParse(example).success).toBe(true);
    }
    expect(examples).toContainEqual(
      expect.arrayContaining([
        expect.objectContaining({
          usuario: expect.objectContaining({
            id: expect.any(String),
            nome: expect.any(String),
            ativo: expect.any(Boolean),
          }),
        }),
        expect.objectContaining({ usuario: null }),
      ]),
    );
  });

  it.each([
    ["POST /users", create],
    ["PATCH /users/{id}", update],
  ] as const)("publishes both 400 forms for %s", (operation, route) => {
    const label = `${operation} 400`;
    const { media, schema } = responseMedia(
      route?.responses?.["400"],
      problemMediaType,
      label,
    );
    const badRequest = isReferenceObject(schema)
      ? document.components?.schemas?.[
          schema.$ref.replace("#/components/schemas/", "")
        ]
      : schema;
    assert(
      badRequest && !isReferenceObject(badRequest),
      `Missing 400 alternatives: ${operation}`,
    );
    const alternatives = badRequest.oneOf ?? badRequest.anyOf;
    expect(alternatives).toHaveLength(2);
    expect(alternatives).toContainEqual({ $ref: userProblemRef });

    const examples = expectPublishedExamples(media, label);
    const validationExamples = examples.filter(
      (example) => !carriesCode(example),
    );
    expect(validationExamples.length, label).toBeGreaterThan(0);
    for (const example of validationExamples) {
      expect(example).toMatchObject({
        type: validationProblemType,
        status: 400,
        errors: expect.arrayContaining([
          expect.objectContaining({
            path: expect.any(String),
            message: expect.any(String),
          }),
        ]),
      });
    }
    expectCodedExamples(
      examples.filter(carriesCode),
      ["VENDEDOR_SEM_CODIGO"],
      label,
    );
  });

  it.each([
    [
      "POST /users",
      "409",
      create,
      ["EMAIL_JA_CADASTRADO", "VENDEDOR_JA_LIGADO"],
    ],
    ["POST /users", "422", create, ["VENDEDOR_DESCONHECIDO"]],
    [
      "PATCH /users/{id}",
      "409",
      update,
      ["VENDEDOR_JA_LIGADO", "ULTIMO_ADMINISTRADOR"],
    ],
    ["PATCH /users/{id}", "422", update, ["VENDEDOR_DESCONHECIDO"]],
  ] as const)(
    "publishes %s response at status %s with UserProblem",
    (operation, status, route, codes) => {
      const label = `${operation} ${status}`;
      const { media, schema } = responseMedia(
        route?.responses?.[status],
        problemMediaType,
        label,
      );
      expect(schema.$ref, label).toBe(userProblemRef);
      expectCodedExamples(expectPublishedExamples(media, label), codes, label);
    },
  );

  it("publishes all five UserProblem codes with their status guidance", () => {
    const problem = document.components?.schemas?.UserProblem;
    assert(
      problem && !isReferenceObject(problem),
      "Missing UserProblem component",
    );
    const code = problem.properties?.codigo;
    assert(
      code && !isReferenceObject(code),
      "Missing UserProblem codigo property",
    );
    expect(code).toMatchObject({
      type: "string",
      enum: Object.keys(problemCases),
    });
    expect(problem.required).toContain("codigo");
    expect(problem.additionalProperties).toBe(false);
    expect(runtimeSchemas.USER_PROBLEM_CODES).toEqual(
      Object.keys(problemCases),
    );
    expect(runtimeSchemas.USER_PROBLEM_TYPES).toEqual(
      Object.fromEntries(
        Object.entries(problemCases).map(([codigo, { type }]) => [
          codigo,
          type,
        ]),
      ),
    );

    const description = code.description ?? "";
    for (const [codigo, { status }] of Object.entries(problemCases)) {
      const pair = new RegExp(
        `\\b${codigo}\\b[^.!?]*\\b${status}\\b|\\b${status}\\b[^.!?]*\\b${codigo}\\b`,
      );
      expect(description, codigo).toMatch(pair);
    }
    expect(description).toMatch(/display|message/i);
  });
});
