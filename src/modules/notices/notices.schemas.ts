import {
  clientReferenceSchema,
  contractListItemSchema,
} from "../../shared/contracts/contract-list-item.schemas.js";
import { z } from "../../shared/http/openapi-zod.js";

export const noticesQuerySchema = z.strictObject({});

export const noticesProblemSchema = z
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
  .openapi("NoticesProblem");

export const orderWaitingForFinanceSchema = z
  .strictObject({
    id: z.uuid(),
    numero: z.int().positive(),
    cliente: clientReferenceSchema,
    vendedor: z.strictObject({ id: z.uuid(), nome: z.string() }),
    totalCentavos: z.int().min(0),
    aguardandoDesde: z.iso.datetime().openapi({
      description: "The last time the order entered AGUARDANDO_FINANCEIRO.",
    }),
  })
  .openapi("OrderWaitingForFinance");

export const noticesSchema = z
  .strictObject({
    contratos: z.array(contractListItemSchema).openapi({
      description:
        "Contracts in AVISAR or PRAZO_DE_AVISO_VENCIDO whose notice is not handled, equal to their GET /contratos items and in the same order.",
    }),
    pedidos: z.array(orderWaitingForFinanceSchema).openapi({
      description:
        "Orders in AGUARDANDO_FINANCEIRO for more than one business day (Recife calendar, Monday to Friday), the longest wait first.",
    }),
  })
  .openapi("Notices", {
    example: {
      contratos: [
        {
          id: "10000000-0000-4000-8000-000000000003",
          numero: "CT-SEED-03",
          cliente: {
            id: "20000000-0000-4000-8000-000000000002",
            codigoErp: "C9002",
            razaoSocial: "Example Retail Client",
          },
          inicio: "2026-01-15",
          fim: "2027-01-04",
          avisoPrevioDias: 30,
          antecedenciaAvisoDias: 30,
          renovacaoAutomatica: true,
          temAditivo: false,
          dataLimiteAviso: "2026-12-05",
          situacao: "PRAZO_DE_AVISO_VENCIDO",
          diasAteDataLimite: -5,
          avisoTratadoEm: null,
          avisoTratadoPorNome: null,
        },
      ],
      pedidos: [
        {
          id: "50000000-0000-4000-8000-000000000001",
          numero: 42,
          cliente: {
            id: "20000000-0000-4000-8000-000000000002",
            codigoErp: "C9002",
            razaoSocial: "Example Retail Client",
          },
          vendedor: {
            id: "30000000-0000-4000-8000-000000000002",
            nome: "Example Salesperson",
          },
          totalCentavos: 125000,
          aguardandoDesde: "2026-12-04T18:00:00.000Z",
        },
      ],
    },
  });
