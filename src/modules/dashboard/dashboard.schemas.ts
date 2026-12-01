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

const revenueCents = z.int().openapi({
  description:
    "Sum of the receivables issued in the week, in cents, from the ERP or the spreadsheet history (RN-17). May be zero or negative when a credit note is larger than the receivables.",
});

// Name of the active portal salesperson with this code, if there is one.
const salespersonName = z.string().nullable().openapi({
  example: "Patrícia Lins",
});

export const salespersonRevenueSchema = z
  .strictObject({
    codigoVendedor: z.string().openapi({ example: "Patrícia Lins" }),
    vendedorNome: salespersonName,
    faturamentoCentavos: revenueCents,
  })
  .openapi("SalespersonRevenue");

export const stateRevenueSchema = z
  .strictObject({
    uf: z.string().length(2).openapi({ example: "PE" }),
    faturamentoCentavos: revenueCents,
  })
  .openapi("StateRevenue");

export const weeklySummarySchema = z
  .strictObject({
    semana: z.strictObject(weekRangeFields),
    faturamentoCentavos: revenueCents,
    semanaAnterior: z.strictObject({
      ...weekRangeFields,
      faturamentoCentavos: revenueCents,
    }),
    variacaoPercentual: z.number().nullable().openapi({
      description:
        "(week − previous week) ÷ previous week × 100, rounded to one decimal place. Null when the previous week's revenue is zero or negative.",
      example: 12.5,
    }),
    porVendedor: z.array(salespersonRevenueSchema).openapi({
      description:
        "Revenue by the client's current salesperson, only salespeople with receivables issued in the week, largest first. Adds up to faturamentoCentavos.",
    }),
    porUf: z.array(stateRevenueSchema).openapi({
      description:
        "Revenue by the client's state, only states with receivables issued in the week, largest first. Adds up to faturamentoCentavos.",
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
            "Most recent churn-risk calculation. Null until a risk is calculated (DATA-06).",
        }),
      })
      .openapi({
        description:
          "Clients in the high and medium churn-risk bands, by each client's latest calculation.",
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
export type SalespersonRevenue = z.infer<typeof salespersonRevenueSchema>;
export type StateRevenue = z.infer<typeof stateRevenueSchema>;
export type WeeklySummary = z.infer<typeof weeklySummarySchema>;
export type OverdueClient = z.infer<typeof overdueClientSchema>;
export type OverdueClientList = z.infer<typeof overdueClientListSchema>;
