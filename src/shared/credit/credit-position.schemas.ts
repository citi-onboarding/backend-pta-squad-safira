import { z } from "../http/openapi-zod.js";

// Response shape of a client's credit position (RN-01). Shared by the client
// profile and the order, so both publish the same CreditPosition component.
export const creditPositionSchema = z
  .strictObject({
    limiteCreditoCentavos: z.int(),
    emAbertoCentavos: z.int().min(0).openapi({
      description: "Unpaid ERP receivables due today or later.",
    }),
    vencidoCentavos: z.int().min(0).openapi({
      description: "Unpaid ERP receivables due before today.",
    }),
    limiteDisponivelCentavos: z.int().openapi({
      description:
        "limiteCreditoCentavos − emAbertoCentavos − vencidoCentavos (RN-01). May be negative.",
    }),
  })
  .openapi("CreditPosition");
