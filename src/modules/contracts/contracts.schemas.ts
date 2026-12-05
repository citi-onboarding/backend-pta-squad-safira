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
const contractFilename = z.string().min(1).openapi({
  description: "Filename of the contract PDF.",
});

export const createContractBodySchema = z
  .strictObject({
    numero: contractNumber,
    clienteId: z.uuid(),
    inicio: z.iso.date(),
    fim: z.iso.date(),
    avisoPrevioDias: nonNegativeInteger,
    renovacaoAutomatica: z.boolean(),
    prazoPagamentoDias: nonNegativeInteger.optional(),
    volumeMinimoCentavos: nonNegativeInteger.optional(),
    temAditivo: z.boolean(),
    arquivo: contractFilename,
    documentoId: z.uuid().optional(),
  })
  .refine(({ inicio, fim }) => fim >= inicio, {
    path: ["fim"],
    error: "The end date must be on or after the start date.",
  })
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
    renovacaoAutomatica: z.boolean(),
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
    temAditivo: z.boolean(),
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
