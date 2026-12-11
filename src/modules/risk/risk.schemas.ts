import { z } from "../../shared/http/openapi-zod.js";

// The ERP writes the salesperson's name as the code ("Patrícia Lins") and the
// segment as a label, so both filters are free text. Empty means no filter.
export const churnRiskListQuerySchema = z.strictObject({
  vendedor: z.string().trim().max(100).optional().openapi({
    description:
      "Salesperson's name in the ERP (codigoVendedor), sent URL-encoded, exact match. Only the sales manager and the finance role may send a non-empty value; a salesperson gets 403. Empty is the same as absent.",
    example: "Patrícia Lins",
  }),
  segmento: z.string().trim().max(100).optional().openapi({
    description:
      "Client segment, exact match, one of segmentos. Empty is the same as absent.",
    example: "Construtora",
  }),
});

export const riskIdSchema = z.strictObject({ riscoId: z.uuid() });

const calculatedAt = z.iso.datetime().openapi({
  description: "Time of the calculation this risk belongs to.",
  example: "2026-12-07T09:00:00.000Z",
});

export const contactOutcomeSchema = z
  .enum([
    "VAI_VOLTAR_A_COMPRAR",
    "SEM_INTERESSE",
    "PROBLEMA_COM_A_DISTRILUX",
    "SEM_RESPOSTA",
    "CLIENTE_PERDIDO",
  ])
  .openapi("ChurnContactOutcome", {
    description:
      "Outcome of the contact attempt (question 20). CLIENTE_PERDIDO marks the client as lost after the salesperson checked the situation (question 18).",
  });

const nextAction = z.string().trim().min(1).max(500).openapi({
  description: "What happens next with the client, in the user's words.",
  example: "Ligar de novo na segunda para fechar o pedido da obra.",
});

export const recordContactBodySchema = z
  .strictObject({
    resultado: contactOutcomeSchema,
    proximaAcao: nextAction,
  })
  .openapi("RecordChurnRiskContact");

export const churnRiskContactSchema = z
  .strictObject({
    em: z.iso.datetime().openapi({ example: "2026-12-08T13:30:00.000Z" }),
    porNome: z.string().openapi({
      description: "Name of the user who recorded the contact.",
      example: "Fernanda Cavalcanti",
    }),
    resultado: z.union([contactOutcomeSchema, z.null()]).openapi({
      description:
        "Null only on contacts recorded before question 20 was answered.",
    }),
    proximaAcao: nextAction.nullable().openapi({
      description:
        "Null only on contacts recorded before question 20 was answered.",
    }),
  })
  .openapi("ChurnRiskContact");

export const churnRiskListItemSchema = z
  .strictObject({
    riscoId: z.uuid().openapi({
      description:
        "The risk row of the latest calculation; the contact is recorded on it.",
    }),
    cliente: z.strictObject({
      id: z.uuid(),
      codigoErp: z.string().openapi({ example: "C9001" }),
      razaoSocial: z.string().openapi({ example: "Construtora Exemplo Ltda" }),
      segmento: z.string().openapi({ example: "Construtora" }),
    }),
    codigoVendedor: z.string().openapi({
      description: "Salesperson's name in the ERP.",
      example: "Patrícia Lins",
    }),
    vendedorNome: z.string().nullable().openapi({
      description:
        "Name of the active portal user with this codigoVendedor, or null.",
      example: "Patrícia",
    }),
    faixa: z.enum(["ALTO", "MEDIO"]).openapi({
      description: "Only the high and medium bands are listed.",
    }),
    motivoPrincipal: z.string().openapi({
      example: "Está há 75 dias sem comprar.",
    }),
    calculadoEm: calculatedAt,
    ultimaCompraEm: z.iso.date().nullable().openapi({
      description:
        "Latest issue date of the client's receivables, ERP or spreadsheet (RN-17), never the dashboard's orders placed; null when the client has no receivable.",
      example: "2026-09-23",
    }),
    faturamento12MesesCentavos: z.int().openapi({
      description:
        "Sum of the client's receivables issued from 365 days before today up to today (America/Recife), ERP and spreadsheet, any payment status (RN-17), never the dashboard's orders placed. May be zero or negative when an unpaid credit note is larger than the receivables.",
      example: 4_830_000,
    }),
    // A union, not .nullable(): zod-to-openapi 9.1.0 drops the null of a
    // nullable named schema.
    contato: z.union([churnRiskContactSchema, z.null()]).openapi({
      description:
        "The client's most recent recorded contact, from any calculation, or null.",
    }),
    prazoContato: z.iso.date().nullable().openapi({
      description:
        "High band only: 2 business days (Monday to Friday, holidays not counted) after the first calculation of the client's current run in ALTO (question 20). Null in the medium band.",
      example: "2026-12-09",
    }),
    contatoAtrasado: z.boolean().openapi({
      description:
        "True when today (America/Recife) is after prazoContato and no contact was recorded since the start of the run. Always false in the medium band.",
    }),
  })
  .openapi("ChurnRiskListItem");

export const churnRiskListSchema = z
  .strictObject({
    calculadoEm: z.iso.datetime().nullable().openapi({
      description:
        "Time of the latest calculation (the largest calculadoEm), or null when no risk was ever calculated.",
      example: "2026-12-07T09:00:00.000Z",
    }),
    segmentos: z.array(z.string()).openapi({
      description:
        "Filter choices: the distinct segments of the listed clients before the vendedor and segmento filters, within the user's portfolio, sorted.",
      example: ["Construtora", "Revenda"],
    }),
    vendedores: z
      .array(
        z.strictObject({
          codigoVendedor: z.string().openapi({ example: "Patrícia Lins" }),
          nome: z.string().nullable().openapi({ example: "Patrícia" }),
        }),
      )
      .openapi({
        description:
          "Filter choices: the distinct salespeople of the listed clients before the vendedor and segmento filters, within the user's portfolio, one per codigoVendedor, sorted by it.",
      }),
    itens: z.array(churnRiskListItemSchema).openapi({
      description:
        "ATIVO clients of the latest calculation in the ALTO and MEDIO bands: ALTO before MEDIO, larger probability first, then company name, then client id. Not paged.",
    }),
  })
  .openapi("ChurnRiskList");

export const CHURN_RISK_CONTACT_PROBLEM_CODES = [
  "CONTATO_JA_REGISTRADO",
  "RISCO_DESATUALIZADO",
] as const;

export const churnRiskContactProblemSchema = z
  .strictObject({
    type: z.url().openapi({
      example: "https://distrilux.dev/problems/churn-risk-contact",
    }),
    title: z.string().openapi({ example: "Conflict" }),
    status: z.literal(409),
    detail: z.string().openapi({
      description: "English explanation for developers; not for the screen.",
    }),
    instance: z.string(),
    requestId: z.string(),
    codigo: z.enum(CHURN_RISK_CONTACT_PROBLEM_CODES).openapi({
      description:
        "CONTATO_JA_REGISTRADO: the risk already has a contact, which is kept. RISCO_DESATUALIZADO: the risk is not an item of the current list (a risk that is not the client's most recent calculation, a risk outside the latest calculation, a BAIXO risk, or a risk of a client that is no longer ATIVO); read the list again.",
    }),
  })
  .openapi("ChurnRiskContactProblem");

export type ChurnRiskListQuery = z.infer<typeof churnRiskListQuerySchema>;
export type RecordContactBody = z.infer<typeof recordContactBodySchema>;
export type ChurnRiskContact = z.infer<typeof churnRiskContactSchema>;
export type ChurnRiskListItem = z.infer<typeof churnRiskListItemSchema>;
export type ChurnRiskList = z.infer<typeof churnRiskListSchema>;
export type ChurnRiskContactProblem = z.infer<
  typeof churnRiskContactProblemSchema
>;
