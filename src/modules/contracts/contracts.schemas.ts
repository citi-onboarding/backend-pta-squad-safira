import { daysBetween } from "../../shared/credit/business-date.js";
import { z } from "../../shared/http/openapi-zod.js";

export const contractStatusSchema = z
  .enum(["EM_DIA", "AVISAR", "PRAZO_DE_AVISO_VENCIDO", "VENCIDO"])
  .openapi("ContractNoticeStatus");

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

const contractNumber = z
  .string()
  .min(1)
  .regex(/^\S(?:[\s\S]*\S)?$/, {
    error: "Contract number must have no leading or trailing whitespace.",
  });
const nonNegativeInteger = z.int().min(0);
const postgresNonNegativeInteger = nonNegativeInteger.max(2_147_483_647);
const earliestContractDate = "0001-01-01";
/** Question 19: notice 30 days before the deadline unless the contract sets more. */
export const ANTECEDENCIA_AVISO_PADRAO_DIAS = 30;
const noticeLeadTime = z
  .int()
  .min(ANTECEDENCIA_AVISO_PADRAO_DIAS)
  .max(3650)
  .openapi({
    description:
      "Calendar days before dataLimiteAviso when the contract enters AVISAR. 30 by default; the sales team may set a longer lead time per contract, never a shorter one.",
  });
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

export const contractListItemSchema = z
  .strictObject({
    id: z.uuid(),
    numero: contractNumber,
    cliente: z.strictObject({
      id: z.uuid(),
      codigoErp: z.string(),
      razaoSocial: z.string(),
    }),
    inicio: z.iso.date(),
    fim: z.iso.date(),
    avisoPrevioDias: nonNegativeInteger,
    antecedenciaAvisoDias: noticeLeadTime,
    renovacaoAutomatica: z.boolean(),
    temAditivo: z.boolean(),
    dataLimiteAviso: z.iso.date().openapi({
      description: "End date minus the notice period in calendar days.",
    }),
    situacao: contractStatusSchema,
    diasAteDataLimite: z.int().openapi({
      description:
        "Calendar days until the notice deadline, relative to today in Recife. Negative after the deadline.",
    }),
    avisoTratadoEm: z.null(),
  })
  .openapi("ContractListItem");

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
        "CONTRATO_JA_CADASTRADO and DOCUMENTO_JA_CONFIRMADO, from the IA-04 implementation, are returned with 409. CLIENTE_NAO_ENCONTRADO, DOCUMENTO_NAO_ENCONTRADO, and DOCUMENTO_INVALIDO, from the IA-04 implementation (a document that is not a CONTRATO awaiting confirmation), are returned with 422. The web client selects the displayed message using codigo alone. The detail field is for developers.",
    }),
  })
  .openapi("ContractCreateProblem");
