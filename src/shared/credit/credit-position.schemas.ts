import { z } from "../http/openapi-zod.js";

// Response shape of a client's credit position (RN-01). Shared by the client
// profile and the order, so both publish the same CreditPosition component.
// Amounts have no minimum: an unpaid ERP credit note is a negative receivable,
// and a minimum would make the response parse fail with a 500 (PM review of
// #28 for the dashboard; the same rule applies here).
export const creditPositionSchema = z
  .strictObject({
    limiteCreditoCentavos: z.int(),
    emAbertoCentavos: z.int().openapi({
      description:
        "Unpaid ERP receivables due today or later. May be negative when a credit note is larger than the receivables.",
    }),
    vencidoCentavos: z.int().openapi({
      description:
        "Unpaid ERP receivables due before today. May be negative when a credit note is larger than the receivables.",
    }),
    pedidosNaoFaturadosCentavos: z.int().openapi({
      description:
        "Portal orders sent to the ERP (ENVIADO_AO_ERP) that no ERP receivable mentions yet, plus orders in ENVIANDO, AGUARDANDO_FINANCEIRO, and APROVADO, to be deducted from the available credit (RN-01 deviation approved by the PM on 2026-11-30). Not deducted yet in this version: always 0 until the BACK-07 implementation.",
    }),
    limiteDisponivelCentavos: z.int().openapi({
      description:
        "limiteCreditoCentavos − emAbertoCentavos − vencidoCentavos − pedidosNaoFaturadosCentavos (RN-01). May be negative. Not deducted yet in this version: pedidosNaoFaturadosCentavos is 0 until the BACK-07 implementation.",
    }),
  })
  .openapi("CreditPosition");
