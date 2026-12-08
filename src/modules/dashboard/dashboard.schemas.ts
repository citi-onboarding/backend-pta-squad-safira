import { z } from "../../shared/http/openapi-zod.js";

export const weekQuerySchema = z.strictObject({
  // An empty value (data=) means no date, like a missing one.
  data: z
    .preprocess(
      (value) => (value === "" ? undefined : value),
      z.iso.date().optional(),
    )
    .openapi({
      description:
        "Any day of the week to summarize (Monday to Sunday, America/Recife). Without it, or empty, the current week.",
      example: "2026-11-26",
    }),
});

export const overdueClientsQuerySchema = z.strictObject({
  // The ERP sends the salesperson's name as the code (for example
  // "Patrícia Lins"), so the code is free text. Empty means no filter.
  vendedor: z.string().trim().max(100).optional().openapi({
    description:
      "Salesperson code, as the ERP writes it. Lists only that salesperson's clients; empty lists every client.",
    example: "Patrícia Lins",
  }),
});

const weekRangeFields = {
  inicio: z.iso.date().openapi({
    description: "Monday of the week.",
    example: "2026-11-23",
  }),
  fim: z.iso.date().openapi({
    description: "Sunday of the week.",
    example: "2026-11-29",
  }),
};

// "Sales" are the orders placed, as the sales manager answered on 2026-12-02
// (question 16), not the receivables issued.
const salesCents = z.int().openapi({
  description:
    "Value of the orders placed in the week, in cents, each order once by its number: a spreadsheet order on its date, a portal order on the day it reached the ERP, or an order known only from its ERP receivables on their earliest issue date. Spreadsheet receivables never count. May be zero or negative when a credit note is larger than the receivables of an order known only from them.",
});

// The client's salesperson as the ERP writes it (the ERP has no salesperson
// code, so the name is the code); the overdue clients filter takes it.
const salespersonCode = z.string().openapi({
  description:
    "The client's salesperson as the ERP writes it, the value the vendedor filter of GET /painel/clientes-em-atraso takes.",
  example: "Patrícia Lins",
});

// Name of the active portal salesperson with this code, if there is one.
const salespersonName = z.string().nullable().openapi({
  example: "Patrícia Lins",
});

export const salespersonSalesSchema = z
  .strictObject({
    codigoVendedor: salespersonCode,
    vendedorNome: salespersonName,
    vendasCentavos: salesCents,
  })
  .openapi("SalespersonSales");

export const stateSalesSchema = z
  .strictObject({
    uf: z.string().length(2).openapi({ example: "PE" }),
    vendasCentavos: salesCents,
  })
  .openapi("StateSales");

export const weeklySummarySchema = z
  .strictObject({
    semana: z.strictObject(weekRangeFields),
    vendasCentavos: salesCents,
    semanaAnterior: z.strictObject({
      ...weekRangeFields,
      vendasCentavos: salesCents,
    }),
    variacaoPercentual: z.number().nullable().openapi({
      description:
        "(week − previous week) ÷ previous week × 100, rounded to one decimal place. Null when the previous week's sales are zero or negative.",
      example: 12.5,
    }),
    porVendedor: z.array(salespersonSalesSchema).openapi({
      description:
        "Sales by the client's current salesperson, only salespeople with orders in the week, largest first. Adds up to vendasCentavos.",
    }),
    porUf: z.array(stateSalesSchema).openapi({
      description:
        "Sales by the client's state, only states with orders in the week, largest first. Adds up to vendasCentavos.",
    }),
    clientesEmAtraso: z
      .strictObject({
        quantidade: z.int().min(0),
        vencidoCentavos: z.int(),
      })
      .openapi({
        description:
          "Clients with unpaid ERP receivables due before today (America/Recife), whatever the week asked for.",
      }),
    clientesEmRisco: z
      .strictObject({
        alto: z.int().min(0),
        medio: z.int().min(0),
        calculadoEm: z.iso.datetime().nullable().openapi({
          description:
            "Time of the latest churn-risk calculation. Null until a risk is calculated (DATA-06).",
        }),
      })
      .openapi({
        description:
          "ATIVO clients in the high and medium churn-risk bands of the latest calculation (the largest calculadoEm), the same rule and numbers as GET /clientes-em-risco without filters.",
      }),
    ultimaSincronizacao: z.strictObject({
      titulosEm: z.iso.datetime().nullable().openapi({
        description:
          "End time of the last complete receivables sync (SUCESSO or PARCIAL).",
      }),
    }),
  })
  .openapi("WeeklySummary");

export const overdueClientSchema = z
  .strictObject({
    cliente: z.strictObject({
      id: z.uuid(),
      codigoErp: z.string().openapi({ example: "C0116" }),
      razaoSocial: z.string(),
    }),
    codigoVendedor: salespersonCode,
    vendedorNome: salespersonName,
    vencidoCentavos: z.int().openapi({
      description:
        "Unpaid ERP receivables due before today, in cents. May be zero or negative when an overdue credit note is larger than the receivables.",
    }),
    maiorAtrasoDias: z.int().min(1).openapi({
      description: "Days since the oldest overdue due date.",
    }),
  })
  .openapi("OverdueClient");

export const overdueClientListSchema = z
  .strictObject({
    itens: z.array(overdueClientSchema).openapi({
      description:
        "Largest delay first, then largest overdue amount, then company name.",
    }),
  })
  .openapi("OverdueClientList");

export type WeekQuery = z.infer<typeof weekQuerySchema>;
export type OverdueClientsQuery = z.infer<typeof overdueClientsQuerySchema>;
export type SalespersonSales = z.infer<typeof salespersonSalesSchema>;
export type StateSales = z.infer<typeof stateSalesSchema>;
export type WeeklySummary = z.infer<typeof weeklySummarySchema>;
export type OverdueClient = z.infer<typeof overdueClientSchema>;
export type OverdueClientList = z.infer<typeof overdueClientListSchema>;
