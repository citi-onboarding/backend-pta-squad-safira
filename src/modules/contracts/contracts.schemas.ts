import { daysBetween } from "../../shared/credit/business-date.js";
import {
  ANTECEDENCIA_AVISO_PADRAO_DIAS,
  contractListItemSchema,
  contractNumber,
  contractStatusSchema,
  nonNegativeInteger,
  noticeLeadTime,
} from "../../shared/contracts/contract-list-item.schemas.js";
import { z } from "../../shared/http/openapi-zod.js";

export const contractsQuerySchema = z.strictObject({
  situacao: contractStatusSchema.optional().openapi({
    description: "Include only contracts with the given current notice status.",
    param: { example: "AVISAR" },
  }),
  clienteId: z
    .uuid()
    .optional()
    .openapi({
      description: "Include only contracts for this client UUID.",
      param: { example: "20000000-0000-4000-8000-000000000001" },
    }),
});

export const contractIdSchema = z.strictObject({
  id: z.uuid().openapi({
    param: { example: "10000000-0000-4000-8000-000000000001" },
  }),
});

const postgresNonNegativeInteger = nonNegativeInteger.max(2_147_483_647);
const earliestContractDate = "0001-01-01";
const contractFilename = z.string().min(1).openapi({
  description: "Filename of the contract PDF.",
});

export const createContractBodySchema = z
  .strictObject({
    numero: contractNumber,
    clienteId: z.uuid(),
    inicio: z.iso.date().refine((date) => date >= earliestContractDate, {
      error: `The start date must be on or after ${earliestContractDate}.`,
    }),
    fim: z.iso.date().openapi({
      description:
        "End date on or after inicio. Subtracting avisoPrevioDias calendar days must yield 0001-01-01 or later.",
    }),
    avisoPrevioDias: nonNegativeInteger.max(3650),
    antecedenciaAvisoDias: noticeLeadTime.default(
      ANTECEDENCIA_AVISO_PADRAO_DIAS,
    ),
    renovacaoAutomatica: z.boolean(),
    prazoPagamentoDias: postgresNonNegativeInteger.optional(),
    volumeMinimoCentavos: postgresNonNegativeInteger.optional(),
    temAditivo: z.boolean(),
    arquivo: contractFilename
      .regex(/^[^/\\]*$/, {
        error: "The contract filename must not contain path separators.",
      })
      .openapi({ description: "Filename of the contract PDF without a path." }),
    documentoId: z.uuid().optional(),
  })
  .refine(({ inicio, fim }) => fim >= inicio, {
    path: ["fim"],
    error: "The end date must be on or after the start date.",
  })
  .refine(
    ({ fim, avisoPrevioDias }) =>
      avisoPrevioDias <= daysBetween(earliestContractDate, fim),
    {
      path: ["avisoPrevioDias"],
      error: "The notice deadline must be on or after 0001-01-01.",
    },
  )
  .openapi("CreateContract");

export const contractSummarySchema = z
  .strictObject({
    emDia: nonNegativeInteger,
    avisar: nonNegativeInteger,
    prazoDeAvisoVencido: nonNegativeInteger,
    vencido: nonNegativeInteger,
  })
  .openapi("ContractSummary", {
    description: "Status counts for all contracts, regardless of list filters.",
  });

export const contractListSchema = z
  .strictObject({
    contratos: z.array(contractListItemSchema),
    resumo: contractSummarySchema,
  })
  .openapi("ContractList");

export const contractDetailSchema = z
  .strictObject({
    ...contractListItemSchema.shape,
    prazoPagamentoDias: nonNegativeInteger.nullable(),
    volumeMinimoCentavos: nonNegativeInteger.nullable(),
    arquivo: contractFilename,
    documentoId: z.uuid().nullable(),
    criadoEm: z.iso.datetime(),
  })
  .openapi("ContractDetail");

export const contractProblemSchema = z
  .looseObject({
    type: z.url(),
    title: z.string(),
    status: z.int().min(400).max(599),
    detail: z.string(),
    instance: z.string(),
    requestId: z.string(),
    errors: z
      .array(z.strictObject({ path: z.string(), message: z.string() }))
      .optional(),
  })
  .openapi("ContractProblem");

export const CONTRACT_PROBLEM_CODES = [
  "CONTRATO_JA_CADASTRADO",
  "CLIENTE_NAO_ENCONTRADO",
  "DOCUMENTO_NAO_ENCONTRADO",
  "DOCUMENTO_JA_CONFIRMADO",
  "DOCUMENTO_INVALIDO",
] as const;

export type ContractProblemCode = (typeof CONTRACT_PROBLEM_CODES)[number];

export const CONTRACT_PROBLEM_TYPES: Record<ContractProblemCode, string> = {
  CONTRATO_JA_CADASTRADO:
    "https://distrilux.dev/problems/contract-already-registered",
  CLIENTE_NAO_ENCONTRADO: "https://distrilux.dev/problems/client-not-found",
  DOCUMENTO_NAO_ENCONTRADO: "https://distrilux.dev/problems/document-not-found",
  DOCUMENTO_JA_CONFIRMADO:
    "https://distrilux.dev/problems/document-already-confirmed",
  DOCUMENTO_INVALIDO: "https://distrilux.dev/problems/invalid-document",
};

export const contractCreateProblemSchema = z
  .strictObject({
    type: z.url(),
    title: z.string(),
    status: z.union([z.literal(409), z.literal(422)]),
    detail: z.string().openapi({ description: "Explanation for developers." }),
    instance: z.string(),
    requestId: z.string(),
    codigo: z.enum(CONTRACT_PROBLEM_CODES).openapi({
      description:
        "CONTRATO_JA_CADASTRADO and DOCUMENTO_JA_CONFIRMADO are returned with 409. CLIENTE_NAO_ENCONTRADO, DOCUMENTO_NAO_ENCONTRADO, and DOCUMENTO_INVALIDO (a document that is not a CONTRATO awaiting confirmation) are returned with 422. The web client selects the displayed message using codigo alone. The detail field is for developers.",
    }),
  })
  .openapi("ContractCreateProblem");

// E03: marking a contract notice as handled.
export const CONTRACT_NOTICE_PROBLEM_CODES = [
  "AVISO_JA_TRATADO",
  "CONTRATO_SEM_AVISO",
] as const;

export type ContractNoticeProblemCode =
  (typeof CONTRACT_NOTICE_PROBLEM_CODES)[number];

export const CONTRACT_NOTICE_PROBLEM_TYPES: Record<
  ContractNoticeProblemCode,
  string
> = {
  AVISO_JA_TRATADO: "https://distrilux.dev/problems/notice-already-handled",
  CONTRATO_SEM_AVISO: "https://distrilux.dev/problems/contract-without-notice",
};

export const contractNoticeProblemSchema = z
  .strictObject({
    type: z.url(),
    title: z.string(),
    status: z.literal(409),
    detail: z.string().openapi({ description: "Explanation for developers." }),
    instance: z.string(),
    requestId: z.string(),
    codigo: z.enum(CONTRACT_NOTICE_PROBLEM_CODES).openapi({
      description:
        "AVISO_JA_TRATADO: the notice was already handled, also when two requests race; the first manager and time are kept. CONTRATO_SEM_AVISO: the contract is EM_DIA or VENCIDO, so it has no notice to handle. The web client selects the displayed message using codigo alone.",
    }),
  })
  .openapi("ContractNoticeProblem");

export const markNoticeHandledBodySchema = z.strictObject({});
