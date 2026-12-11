import { describe, expect, it } from "vitest";

import { createOpenApiDocument } from "../../shared/http/openapi.js";
import "./substitutions.openapi.js";
import {
  createSubstitutionBodySchema,
  substitutionIdSchema,
  substitutionListSchema,
  substitutionProblemSchema,
  SUBSTITUTION_PROBLEM_TYPES,
} from "./substitutions.schemas.js";

interface SchemaObject {
  type?: string;
  items?: { $ref?: string };
  properties?: Record<string, { enum?: string[]; type?: unknown }>;
  required?: string[];
  additionalProperties?: boolean;
}

const body = {
  vendedorId: "019a0000-0000-7000-8000-000000000011",
  substitutoId: "019a0000-0000-7000-8000-000000000012",
  inicio: "2027-01-04",
  fim: "2027-01-15",
};

const item = {
  id: "019a0000-0000-7000-8000-000000000201",
  vendedor: {
    id: body.vendedorId,
    nome: "Patrícia",
    codigoVendedor: "Patrícia Lins",
  },
  substituto: {
    id: body.substitutoId,
    nome: "Juliana",
    codigoVendedor: "Juliana Freitas",
  },
  inicio: body.inicio,
  fim: body.fim,
  situacao: "AGENDADA",
  motivoSemEfeito: null,
  criadoEm: "2026-12-10T12:00:00.000Z",
};

describe("substitutions OpenAPI contract", () => {
  const document = createOpenApiDocument();
  const schemas = document.components?.schemas ?? {};
  const schema = (name: string) => schemas[name] as SchemaObject;
  const statuses = (responses: object | undefined) =>
    Object.keys(responses ?? {}).sort();

  it("publishes the list, the creation, the salespeople, and the end", () => {
    const paths = document.paths ?? {};

    expect(statuses(paths["/substituicoes"]?.get?.responses)).toEqual([
      "200",
      "401",
      "403",
    ]);
    expect(statuses(paths["/substituicoes"]?.post?.responses)).toEqual([
      "201",
      "400",
      "401",
      "403",
      "409",
      "422",
    ]);
    expect(
      statuses(paths["/substituicoes/vendedores"]?.get?.responses),
    ).toEqual(["200", "401", "403"]);
    expect(
      statuses(paths["/substituicoes/{id}/encerrar"]?.post?.responses),
    ).toEqual(["204", "400", "401", "403", "404", "409"]);
  });

  it("publishes the item with both salespeople, the dates, and the situation", () => {
    expect(schema("SubstitutionItem").required?.sort()).toEqual(
      Object.keys(item).sort(),
    );
    expect(schema("SubstitutionItem").properties?.situacao?.enum).toEqual([
      "EM_VIGOR",
      "AGENDADA",
      "SEM_EFEITO",
    ]);
    expect(
      schema("SubstitutionItem").properties?.motivoSemEfeito,
    ).toMatchObject({
      type: ["string", "null"],
      enum: [
        "VENDEDOR_INATIVO",
        "VENDEDOR_NAO_E_VENDEDOR",
        "VENDEDOR_SEM_CODIGO",
        "SUBSTITUTO_INATIVO",
        "SUBSTITUTO_NAO_E_VENDEDOR",
        null,
      ],
    });
    expect(schema("SubstitutionList").required).toEqual(["itens"]);
  });

  it("publishes a strict creation body with the four fields", () => {
    expect(schema("CreateSubstitution").required?.sort()).toEqual(
      Object.keys(body).sort(),
    );
    expect(schema("CreateSubstitution").additionalProperties).toBe(false);
  });

  it("publishes every problem code", () => {
    expect(schema("SubstitutionProblem").properties?.codigo?.enum).toEqual([
      "VENDEDOR_INVALIDO",
      "MESMO_VENDEDOR",
      "PERIODO_INVALIDO",
      "SUBSTITUICAO_SOBREPOSTA",
      "SUBSTITUICAO_ENCERRADA",
    ]);
  });
});

describe("substitution schemas", () => {
  it("accepts a creation body and an item", () => {
    expect(createSubstitutionBodySchema.parse(body)).toEqual(body);
    expect(substitutionListSchema.parse({ itens: [item] }).itens).toHaveLength(
      1,
    );
  });

  it.each([
    ["an unknown field", { ...body, observacao: "x" }],
    ["a missing field", { ...body, fim: undefined }],
    ["an id that is not a uuid", { ...body, vendedorId: "patricia" }],
    ["a date with time", { ...body, inicio: "2027-01-04T00:00:00Z" }],
    ["a date that does not exist", { ...body, fim: "2027-02-30" }],
  ])("rejects a creation body with %s", (_case, invalid) => {
    expect(createSubstitutionBodySchema.safeParse(invalid).success).toBe(false);
  });

  it("rejects an id that is not a uuid in the path", () => {
    expect(substitutionIdSchema.safeParse({ id: "1" }).success).toBe(false);
  });

  it("accepts a problem with its code and type", () => {
    const problem = {
      type: SUBSTITUTION_PROBLEM_TYPES.SUBSTITUICAO_SOBREPOSTA,
      title: "Conflict",
      status: 409,
      detail: "The salesperson already has a substitution in this period.",
      instance: "/substituicoes",
      requestId: "request-1",
      codigo: "SUBSTITUICAO_SOBREPOSTA",
    };

    expect(substitutionProblemSchema.parse(problem)).toEqual(problem);
  });
});
