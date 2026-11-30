import { creditPositionSchema } from "../../shared/credit/credit-position.schemas.js";
import {
  StatusCliente,
  StatusPedido,
} from "../../shared/database/generated/enums.js";
import { z } from "../../shared/http/openapi-zod.js";

// The order rules (whole quantity from 1 to 9999, at most 50 lines after
// summing repeated products, active products) are checked by the service and
// answer 422. These schemas check only the shape of a request, which answers
// 400 (design: "Rules answer 422 in the service").
export const ORDER_MAX_LINES = 50 as const;
export const ORDER_MAX_QUANTITY = 9999 as const;

export const orderIdSchema = z.strictObject({ id: z.uuid() });

export const openDraftBodySchema = z
  .strictObject({ clienteId: z.uuid() })
  .openapi("OpenOrderDraft");

// A line is not strict: a unit price or any other extra property is dropped
// here, so the server price is always used (task BACK-06).
const itemLineSchema = z
  .object({
    produtoId: z.uuid(),
    quantidade: z.number().openapi({
      description: `Whole number from 1 to ${String(ORDER_MAX_QUANTITY)}; checked by the server (422).`,
      example: 2,
    }),
  })
  .openapi("OrderItemLine");

export const setItemsBodySchema = z
  .strictObject({
    itens: z.array(itemLineSchema).openapi({
      description: `Replaces every item. Lines of the same product are summed; at most ${String(ORDER_MAX_LINES)} lines after the sum (RN-06). Prices come from the product table.`,
    }),
  })
  .openapi("SetOrderItems");

const userRefSchema = z.strictObject({
  id: z.uuid(),
  nome: z.string(),
});

export const orderItemSchema = z
  .strictObject({
    produtoId: z.uuid(),
    codigoErp: z.string().openapi({ example: "P9001" }),
    descricao: z.string(),
    unidade: z.string(),
    quantidade: z.int().min(1).max(ORDER_MAX_QUANTITY),
    precoUnitarioCentavos: z.int().min(0).openapi({
      description: "Product table price when the line was last set.",
    }),
    subtotalCentavos: z.int().min(0).openapi({
      description: "quantidade × precoUnitarioCentavos.",
    }),
  })
  .openapi("OrderItem");

export const orderStatusChangeSchema = z
  .strictObject({
    de: z.enum(StatusPedido).nullable().openapi({
      description: "Null for the entry that opened the order.",
    }),
    para: z.enum(StatusPedido),
    usuario: userRefSchema,
    motivo: z.string().nullable(),
    em: z.iso.datetime(),
  })
  .openapi("OrderStatusChange");

export const orderSchema = z
  .strictObject({
    id: z.uuid(),
    numero: z.int().min(1).openapi({
      description: "Sequential order number shown on the screens.",
      example: 1,
    }),
    status: z.enum(StatusPedido),
    cliente: z.strictObject({
      id: z.uuid(),
      codigoErp: z.string().openapi({ example: "C9001" }),
      razaoSocial: z.string(),
      status: z.enum(StatusCliente),
    }),
    vendedor: z
      .strictObject({
        codigoVendedor: z.string(),
        nome: z.string().nullable(),
      })
      .openapi({
        description:
          "The client's portfolio: its salesperson code and the name of the active salesperson user with that code, if there is one.",
      }),
    criadoPor: userRefSchema.openapi({
      description: "The user who opened the draft.",
    }),
    itens: z.array(orderItemSchema),
    totalCentavos: z.int().min(0),
    numeroErp: z.string().nullable().openapi({
      description: "ERP order number; null until the order is sent.",
    }),
    credito: creditPositionSchema,
    disponivelAposPedidoCentavos: z.int().openapi({
      description:
        "credito.limiteDisponivelCentavos − totalCentavos. May be negative.",
    }),
    historico: z.array(orderStatusChangeSchema).openapi({
      description: "Oldest first.",
    }),
    criadoEm: z.iso.datetime(),
    atualizadoEm: z.iso.datetime(),
  })
  .openapi("Order");

export type OpenDraftBody = z.infer<typeof openDraftBodySchema>;
export type SetItemsBody = z.infer<typeof setItemsBodySchema>;
export type OrderItem = z.infer<typeof orderItemSchema>;
export type OrderStatusChange = z.infer<typeof orderStatusChangeSchema>;
export type Order = z.infer<typeof orderSchema>;
