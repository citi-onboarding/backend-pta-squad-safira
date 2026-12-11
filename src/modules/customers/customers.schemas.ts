import { customerContractExpirySchema } from "../../shared/contracts/contract-expiry.schemas.js";
import { StatusCliente } from "../../shared/database/generated/enums.js";
import { creditPositionSchema } from "../../shared/credit/credit-position.schemas.js";
import { z } from "../../shared/http/openapi-zod.js";

// Each search page has at most this many clients; the screen asks the user
// to refine the search when the total is larger (prototype 3.2).
export const CUSTOMER_PAGE_SIZE = 60 as const;
// 600,000 clients at 60 per page, far above the DistriLux portfolio. Keeps
// absurd page numbers from reaching the database.
export const CUSTOMER_MAX_PAGE = 10_000 as const;

export const customerSearchQuerySchema = z.strictObject({
  busca: z.string().trim().max(100).optional().openapi({
    description:
      "Part of the company name, the ERP code, or the CNPJ (with or without punctuation). Empty returns the whole portfolio.",
    example: "11.222.333/0001-81",
  }),
  pagina: z.coerce
    .number()
    .int()
    .min(1)
    .max(CUSTOMER_MAX_PAGE)
    .default(1)
    .openapi({
      description: `Page number, from 1 to ${String(CUSTOMER_MAX_PAGE)}.`,
      example: 1,
    }),
});

export const customerIdSchema = z.strictObject({ id: z.uuid() });

const salespersonFields = {
  codigoVendedor: z.string().openapi({ example: "Patrícia Lins" }),
  // Name of the portal user linked to the salesperson code, if there is one.
  vendedorNome: z.string().nullable().openapi({ example: "Patrícia Lins" }),
};

export const customerListItemSchema = z
  .strictObject({
    id: z.uuid(),
    codigoErp: z.string().openapi({ example: "C0044" }),
    razaoSocial: z.string(),
    cnpj: z.string().openapi({
      description: "Digits only.",
      example: "11222333000181",
    }),
    cidade: z.string(),
    uf: z.string().length(2),
    status: z.enum(StatusCliente),
    ...salespersonFields,
    limiteDisponivelCentavos: z.int().openapi({
      description:
        "limiteCreditoCentavos − emAbertoCentavos − vencidoCentavos − pedidosNaoFaturadosCentavos (RN-01). May be negative.",
    }),
  })
  .openapi("CustomerListItem");

export const customerPageSchema = z
  .strictObject({
    itens: z.array(customerListItemSchema),
    total: z.int().min(0).openapi({
      description: "Number of clients that match the search in the portfolio.",
    }),
    pagina: z.int().min(1),
    tamanhoPagina: z.literal(CUSTOMER_PAGE_SIZE),
  })
  .openapi("CustomerPage");

export const overdueReceivableSchema = z
  .strictObject({
    numero: z.string(),
    parcela: z.int().min(1),
    valorCentavos: z.int(),
    vencimento: z.iso.date().openapi({ example: "2026-11-17" }),
    diasEmAtraso: z.int().min(1),
  })
  .openapi("OverdueReceivable");

// The client's most recent churn-risk calculation (RN-20), BAIXO included.
export const customerChurnRiskSchema = z
  .strictObject({
    faixa: z.enum(["ALTO", "MEDIO", "BAIXO"]),
    motivoPrincipal: z.string().openapi({
      example: "Está há 75 dias sem comprar.",
    }),
    calculadoEm: z.iso.datetime().openapi({
      example: "2026-12-07T09:00:00.000Z",
    }),
  })
  .openapi("CustomerChurnRisk");

export const customerProfileSchema = z
  .strictObject({
    id: z.uuid(),
    codigoErp: z.string(),
    razaoSocial: z.string(),
    cnpj: z.string(),
    cidade: z.string(),
    uf: z.string().length(2),
    segmento: z.string(),
    status: z.enum(StatusCliente),
    ...salespersonFields,
    contratoVencidoEm: customerContractExpirySchema,
    credito: creditPositionSchema,
    titulosVencidos: z.array(overdueReceivableSchema).openapi({
      description: "Oldest due date first.",
    }),
    ultimoPedidoEm: z.iso.datetime().nullable().openapi({
      description:
        "Latest issue date (Titulo.emissao) of the client's receivables, from any origin, ERP or spreadsheet (RN-17); null when the client has no receivable.",
    }),
    // A union, not .nullable(): zod-to-openapi 9.1.0 drops the null of a
    // nullable named schema, and the published contract would lose it.
    risco: z.union([customerChurnRiskSchema, z.null()]).openapi({
      description:
        "The client's most recent churn-risk calculation, any band, or null when none was calculated (RN-20, US-004).",
    }),
    ultimaSincronizacao: z.strictObject({
      clientesEm: z.iso.datetime().nullable().openapi({
        description: "End time of the last successful client sync.",
      }),
      titulosEm: z.iso.datetime().nullable().openapi({
        description: "End time of the last successful receivables sync.",
      }),
    }),
  })
  .openapi("CustomerProfile");

export type CustomerSearchQuery = z.infer<typeof customerSearchQuerySchema>;
export type CustomerListItem = z.infer<typeof customerListItemSchema>;
export type CustomerPage = z.infer<typeof customerPageSchema>;
export type OverdueReceivable = z.infer<typeof overdueReceivableSchema>;
export type CustomerChurnRisk = z.infer<typeof customerChurnRiskSchema>;
export type CustomerProfile = z.infer<typeof customerProfileSchema>;
