import { z } from "../http/openapi-zod.js";

// The contract list item is read by the contracts routes and by the notices
// (E03), so both publish one ContractListItem.

export const contractStatusSchema = z
  .enum(["EM_DIA", "AVISAR", "PRAZO_DE_AVISO_VENCIDO", "VENCIDO"])
  .openapi("ContractNoticeStatus");

export const contractNumber = z
  .string()
  .min(1)
  .regex(/^\S(?:[\s\S]*\S)?$/, {
    error: "Contract number must have no leading or trailing whitespace.",
  });
export const nonNegativeInteger = z.int().min(0);
/** Question 19: notice 30 days before the deadline unless the contract sets more. */
export const ANTECEDENCIA_AVISO_PADRAO_DIAS = 30;
export const noticeLeadTime = z
  .int()
  .min(ANTECEDENCIA_AVISO_PADRAO_DIAS)
  .max(3650)
  .openapi({
    description:
      "Calendar days before dataLimiteAviso when the contract enters AVISAR. 30 by default; the sales team may set a longer lead time per contract, never a shorter one.",
  });

/** The client as the contract and order lists show it. */
export const clientReferenceSchema = z.strictObject({
  id: z.uuid(),
  codigoErp: z.string(),
  razaoSocial: z.string(),
});

export const contractListItemSchema = z
  .strictObject({
    id: z.uuid(),
    numero: contractNumber,
    cliente: clientReferenceSchema,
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
    avisoTratadoEm: z.iso.datetime().nullable().openapi({
      description:
        "When a sales manager marked the notice as handled (E03). Null while it is not handled.",
    }),
    avisoTratadoPorNome: z.string().nullable().openapi({
      description:
        "Name of the sales manager who marked the notice as handled. Null while it is not handled.",
    }),
  })
  .openapi("ContractListItem");
