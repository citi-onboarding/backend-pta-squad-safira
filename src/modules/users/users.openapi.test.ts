import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { Ajv2020 } from "ajv/dist/2020.js";
import {
  isReferenceObject,
  type MediaTypeObject,
  type OpenAPIObject,
  type OperationObject,
  type ResponseObject,
} from "openapi3-ts/oas31";
import { describe, expect, it } from "vitest";

import { Papel } from "../../shared/database/generated/enums.js";
import * as httpProblem from "../../shared/http/problem.js";
import * as schemas from "./users.schemas.js";
import { UserConflictError } from "./users.service.js";

const document = JSON.parse(
  readFileSync(new URL("../../../openapi.json", import.meta.url), "utf8"),
) as OpenAPIObject;
const runtimeSchemas: Record<string, unknown> = schemas;
const sharedHttpProblem: Record<string, unknown> = httpProblem;
const validationErrorType = sharedHttpProblem.VALIDATION_ERROR_TYPE;
const userProblemRef = "#/components/schemas/UserProblem";
const userBadRequestRef = "#/components/schemas/UserBadRequest";
const problemMediaType = "application/problem+json";
const validationProblemType = "https://distrilux.dev/problems/validation-error";

const problemCases = runtimeSchemas.USER_PROBLEM_STATUS as
  | Readonly<Record<schemas.UserProblemCode, { status: number; type: string }>>
  | undefined;

const list = document.paths?.["/users/vendedores-erp"]?.get;
const create = document.paths?.["/users"]?.post;
const update = document.paths?.["/users/{id}"]?.patch;
const userOperations = [
  ["POST /users", create],
  ["PATCH /users/{id}", update],
] as const;
const roles = Object.values(Papel);
const occupant = {
  id: "10000000-0000-4000-8000-000000000001",
  nome: "Bruna",
  ativo: false,
};

function schemaComponent(name: string) {
  const component = document.components?.schemas?.[name];
  assert(
    component && !isReferenceObject(component),
    `Missing ${name} component`,
  );
  return component;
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

function readPublishedExamples(media: MediaTypeObject, label: string) {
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
  return examples;
}

function expectPublishedExamples(media: MediaTypeObject, label: string) {
  const examples = readPublishedExamples(media, label);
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

function parseCodedExamples(examples: unknown[], label: string) {
  return examples.filter(carriesCode).map((example) => {
    const parsed = schemas.userProblemSchema.safeParse(example);
    assert(parsed.success, `Invalid UserProblem example: ${label}`);
    return parsed.data;
  });
}

function publishedUserProblems(operation: string, route: OperationObject) {
  return Object.entries(route.responses ?? {}).flatMap(([status, response]) => {
    const media = (response as ResponseObject).content?.[problemMediaType];
    if (!media) {
      return [];
    }
    const label = `${operation} ${status}`;
    return parseCodedExamples(readPublishedExamples(media, label), label);
  });
}

function expectCodedExamples(
  examples: unknown[],
  codes: readonly schemas.UserProblemCode[],
  status: number,
  label: string,
) {
  const problems = parseCodedExamples(examples, label);

  expect(problems).toEqual(
    expect.arrayContaining(
      codes.map((codigo) => expect.objectContaining({ codigo, status })),
    ),
  );
}

describe("users OpenAPI contract", () => {
  it("publishes the ERP salesperson list with administrator access and a valid example", () => {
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
    for (const example of examples) {
      expect(schemas.erpSalespeopleSchema.safeParse(example).success).toBe(
        true,
      );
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

  it.each(userOperations)(
    "publishes both 400 forms for %s",
    (operation, route) => {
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
      expectCodedExamples(examples, ["VENDEDOR_SEM_CODIGO"], 400, label);
    },
  );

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
      expectCodedExamples(
        expectPublishedExamples(media, label),
        codes,
        Number(status),
        label,
      );
    },
  );

  it("publishes all five UserProblem codes with their status guidance", () => {
    const problem = schemaComponent("UserProblem");
    const code = problem.properties?.codigo;
    assert(
      code && !isReferenceObject(code),
      "Missing UserProblem codigo property",
    );
    expect(code).toMatchObject({
      type: "string",
      enum: schemas.USER_PROBLEM_CODES,
    });
    expect(problem.required).toContain("codigo");
    expect(problem.additionalProperties).toBe(false);
    expect(schemas.USER_PROBLEM_CODES).toHaveLength(5);

    const description = code.description ?? "";
    for (const [operation, route] of userOperations) {
      assert(route, `Missing operation: ${operation}`);
      for (const { codigo, status } of publishedUserProblems(
        operation,
        route,
      )) {
        const expectedStatus = problemCases?.[codigo]?.status ?? status;
        const pair = new RegExp(
          `\\b${codigo}\\b[^.!?]*\\b${expectedStatus}\\b|\\b${expectedStatus}\\b[^.!?]*\\b${codigo}\\b`,
        );
        expect(description, codigo).toMatch(pair);
      }
    }
    expect(description).toMatch(/display|message/i);
  });

  it.each([
    ["a valid Papel value", { ...occupant, papel: Papel.GERENTE }, true],
    ["no papel", occupant, false],
    ["a role outside Papel", { ...occupant, papel: "SUPERVISOR" }, false],
  ] as const)(
    "validates an ERP salesperson occupant with %s",
    (_, usuario, valid) => {
      expect(
        schemas.erpSalespeopleSchema.element.safeParse({
          codigoVendedor: "Bruna Dias",
          usuario,
        }).success,
      ).toBe(valid);
    },
  );

  it("publishes papel as a required ERP salesperson occupant property", () => {
    const usuario = schemaComponent("ErpSalesperson").properties?.usuario;
    assert(usuario && !isReferenceObject(usuario), "Missing usuario property");
    const papel = usuario.properties?.papel;
    assert(
      papel && !isReferenceObject(papel),
      "Missing usuario.papel property",
    );
    expect(papel.type).toBe("string");
    expect([...(papel.enum ?? [])].sort()).toEqual([...roles].sort());
    expect(usuario.required).toContain("papel");
  });

  it("publishes a Papel value for every occupant and includes a non-salesperson occupant", () => {
    const label = "GET /users/vendedores-erp 200";
    const { media } = responseMedia(
      list?.responses?.["200"],
      "application/json",
      label,
    );
    const examples = expectPublishedExamples(media, label);
    const occupantRoles = examples.flatMap((example) =>
      schemas.erpSalespeopleSchema
        .parse(example)
        .flatMap(({ usuario }) =>
          usuario === null
            ? []
            : ["papel" in usuario ? usuario.papel : undefined],
        ),
    );
    for (const papel of occupantRoles) {
      expect(roles, "OpenAPI occupant papel").toContain(papel);
    }
    expect(occupantRoles.some((papel) => papel !== Papel.VENDEDOR)).toBe(true);
  });

  it("rejects an empty ERP salesperson code in Zod", () => {
    expect(
      schemas.erpSalespeopleSchema.element.safeParse({
        codigoVendedor: "",
        usuario: null,
      }).success,
    ).toBe(false);
  });

  it("publishes a minimum length of one for the ERP salesperson code", () => {
    const codigo = schemaComponent("ErpSalesperson").properties?.codigoVendedor;
    assert(
      codigo && !isReferenceObject(codigo),
      "Missing codigoVendedor property",
    );
    expect(codigo.minLength).toBe(1);
  });

  it("exports one USER_PROBLEM_STATUS entry for each user problem code", () => {
    expect(problemCases, "USER_PROBLEM_STATUS").toStrictEqual(
      Object.fromEntries(
        schemas.USER_PROBLEM_CODES.map((codigo) => [
          codigo,
          { status: expect.any(Number), type: expect.any(String) },
        ]),
      ),
    );
  });

  it.each(userOperations)(
    "publishes UserProblem examples that match USER_PROBLEM_STATUS for %s",
    (operation, route) => {
      assert(route, `Missing operation: ${operation}`);
      const problems = publishedUserProblems(operation, route);
      expect(problems.length).toBeGreaterThan(0);
      for (const { codigo, status, type } of problems) {
        expect(
          problemCases?.[codigo],
          `USER_PROBLEM_STATUS[${codigo}]`,
        ).toEqual({
          status,
          type,
        });
      }
    },
  );

  it.each(["status", "type"] as const)(
    "accepts a matching UserProblem and rejects a mismatched %s",
    (field) => {
      assert(create, "Missing POST /users operation");
      const problems = publishedUserProblems("POST /users", create);
      const emailConflict = problems.find(
        ({ codigo }) => codigo === "EMAIL_JA_CADASTRADO",
      );
      const missingCode = problems.find(
        ({ codigo }) => codigo === "VENDEDOR_SEM_CODIGO",
      );
      assert(
        emailConflict && missingCode,
        "Missing UserProblem examples for the fixture",
      );
      expect(
        schemas.userProblemSchema.safeParse({
          ...emailConflict,
          [field]: missingCode[field],
        }).success,
        `EMAIL_JA_CADASTRADO with ${field} ${missingCode[field]}`,
      ).toBe(false);
    },
  );

  it("publishes the UserBadRequest component", () => {
    expect(document.components?.schemas?.UserBadRequest).toBeDefined();
  });

  it.each(userOperations)(
    "references UserBadRequest on %s 400",
    (operation, route) => {
      const { schema } = responseMedia(
        route?.responses?.["400"],
        problemMediaType,
        operation,
      );
      expect(schema.$ref).toBe(userBadRequestRef);
      expect(schema).not.toHaveProperty("anyOf");
      expect(schema).not.toHaveProperty("oneOf");
    },
  );

  it("exports the validation error type from the shared problem module", () => {
    expect(validationErrorType, "VALIDATION_ERROR_TYPE").toBe(
      validationProblemType,
    );
  });

  it("publishes the shared validation error type in UserBadRequest", () => {
    const badRequest = schemaComponent("UserBadRequest");
    const alternatives = badRequest.oneOf ?? badRequest.anyOf;
    const validation = alternatives?.find(
      (alternative) =>
        !isReferenceObject(alternative) && alternative.properties?.errors,
    );
    assert(
      validation && !isReferenceObject(validation),
      "Missing validation error schema",
    );
    const type = validation.properties?.type;
    assert(
      type && !isReferenceObject(type),
      "Missing validation error type property",
    );
    expect(type.const === undefined ? type.enum : [type.const]).toEqual([
      validationErrorType,
    ]);
  });

  it.each(userOperations)(
    "publishes the runtime detail for the duplicate salesperson 409 on %s",
    (operation, route) => {
      const label = `${operation} 409`;
      const { media } = responseMedia(
        route?.responses?.["409"],
        problemMediaType,
        label,
      );
      const problems = parseCodedExamples(
        readPublishedExamples(media, label),
        label,
      );
      const conflicts = problems.filter(
        ({ codigo }) => codigo === "VENDEDOR_JA_LIGADO",
      );
      expect(conflicts.length, label).toBeGreaterThan(0);
      const runtimeDetail = new UserConflictError("codigoVendedor").message;
      for (const { detail } of conflicts) {
        expect(detail, label).toBe(runtimeDetail);
      }
    },
  );
});
