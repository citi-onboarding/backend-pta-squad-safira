import { z } from "../../shared/http/openapi-zod.js";
import { NO_COVERAGE_REASONS } from "../../shared/substitutions/coverage.js";

export const SUBSTITUTION_STATUSES = [
  "EM_VIGOR",
  "AGENDADA",
  "SEM_EFEITO",
] as const;

export const substitutionIdSchema = z.strictObject({ id: z.uuid() });

export const createSubstitutionBodySchema = z
  .strictObject({
    vendedorId: z.uuid().openapi({ description: "Who goes on vacation." }),
    substitutoId: z.uuid().openapi({ description: "Who covers them." }),
    inicio: z.iso.date().openapi({
      description: "First day, included. Not before today (America/Recife).",
      example: "2027-01-04",
    }),
    fim: z.iso.date().openapi({
      description: "Last day, included. Not before inicio.",
      example: "2027-01-15",
    }),
  })
  .openapi("CreateSubstitution");

const substitutionSalespersonSchema = z
  .strictObject({
    id: z.uuid(),
    nome: z.string().openapi({ example: "Patrícia" }),
    codigoVendedor: z.string().openapi({ example: "Patrícia Lins" }),
  })
  .openapi("SubstitutionSalesperson");

// A listed user may lose the salesperson code later, and the substitution
// stays listed so it can be ended.
const substitutionPersonSchema = z
  .strictObject({
    id: z.uuid(),
    nome: z.string().openapi({ example: "Juliana" }),
    codigoVendedor: z.string().nullable().openapi({
      description:
        "Null only if the user lost the salesperson code after the substitution was created.",
      example: "Juliana Freitas",
    }),
  })
  .openapi("SubstitutionPerson");

export const substitutionSchema = z
  .strictObject({
    id: z.uuid(),
    vendedor: substitutionPersonSchema,
    substituto: substitutionPersonSchema,
    inicio: z.iso.date(),
    fim: z.iso.date(),
    situacao: z.enum(SUBSTITUTION_STATUSES).openapi({
      description:
        "SEM_EFEITO, whatever the dates, when the substitution gives no coverage; otherwise EM_VIGOR when inicio is today or earlier and AGENDADA when it is later.",
    }),
    motivoSemEfeito: z.enum(NO_COVERAGE_REASONS).nullable().openapi({
      description:
        "Why it gives no coverage; null unless situacao is SEM_EFEITO. With more than one cause, the first in the order of the values. VENDEDOR is the covered user.",
    }),
    criadoEm: z.iso.datetime(),
  })
  .openapi("SubstitutionItem");

export const substitutionListSchema = z
  .strictObject({ itens: z.array(substitutionSchema) })
  .openapi("SubstitutionList");

export const substitutionSalespeopleSchema = z
  .array(substitutionSalespersonSchema)
  .openapi("SubstitutionSalespeople");

export const SUBSTITUTION_PROBLEM_CODES = [
  "VENDEDOR_INVALIDO",
  "MESMO_VENDEDOR",
  "PERIODO_INVALIDO",
  "SUBSTITUICAO_SOBREPOSTA",
  "SUBSTITUICAO_ENCERRADA",
] as const;

export type SubstitutionProblemCode =
  (typeof SUBSTITUTION_PROBLEM_CODES)[number];

// Problem type URI of each code, in the pattern of src/shared/http/problem.ts.
export const SUBSTITUTION_PROBLEM_TYPES: Record<
  SubstitutionProblemCode,
  string
> = {
  VENDEDOR_INVALIDO: "https://distrilux.dev/problems/invalid-salesperson",
  MESMO_VENDEDOR: "https://distrilux.dev/problems/same-salesperson",
  PERIODO_INVALIDO: "https://distrilux.dev/problems/invalid-period",
  SUBSTITUICAO_SOBREPOSTA:
    "https://distrilux.dev/problems/overlapping-substitution",
  SUBSTITUICAO_ENCERRADA: "https://distrilux.dev/problems/substitution-ended",
};

export const substitutionProblemSchema = z
  .strictObject({
    type: z.url().openapi({
      example: SUBSTITUTION_PROBLEM_TYPES.SUBSTITUICAO_SOBREPOSTA,
    }),
    title: z.string().openapi({ example: "Conflict" }),
    status: z.union([z.literal(409), z.literal(422)]),
    detail: z.string().openapi({
      description: "English explanation for developers; not for the screen.",
    }),
    instance: z.string(),
    requestId: z.string(),
    codigo: z.enum(SUBSTITUTION_PROBLEM_CODES).openapi({
      description:
        "Stable code of the rule; the web client shows its own text for it. SUBSTITUICAO_SOBREPOSTA and SUBSTITUICAO_ENCERRADA come with 409, every other code with 422.",
    }),
  })
  .openapi("SubstitutionProblem");

export type CreateSubstitutionBody = z.infer<
  typeof createSubstitutionBodySchema
>;
export type Substitution = z.infer<typeof substitutionSchema>;
export type SubstitutionList = z.infer<typeof substitutionListSchema>;
export type SubstitutionSalespeople = z.infer<
  typeof substitutionSalespeopleSchema
>;
