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

// The client's portfolio, shared by the order and the order list so both
// publish the same shape.
const orderSalespersonSchema = z.strictObject({
  codigoVendedor: z.string(),
  nome: z.string().nullable(),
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
    vendedor: orderSalespersonSchema.openapi({
      description:
        "The client's portfolio: its salesperson code and the name of the active salesperson user with that code, if there is one.",
    }),
    criadoPor: userRefSchema.openapi({
      description: "The user who opened the draft.",
    }),
    itens: z.array(orderItemSchema).openapi({
      description:
        "In the order each product first appeared in the request that set the items; repeated products are summed into the first line.",
    }),
    totalCentavos: z.int().min(0),
    numeroErp: z.string().nullable().openapi({
      description: "ERP order number; null until the order is sent.",
    }),
    credito: creditPositionSchema,
    disponivelAposPedidoCentavos: z.int().openapi({
      description:
        "Available credit minus totalCentavos in RASCUNHO, BLOQUEADO_POR_CREDITO, or AGUARDANDO_FINANCEIRO. In other statuses it equals credito.limiteDisponivelCentavos. May be negative.",
    }),
    historico: z.array(orderStatusChangeSchema).openapi({
      description: "Newest first, as the order timeline shows it.",
    }),
    criadoEm: z.iso.datetime(),
    atualizadoEm: z.iso.datetime(),
  })
  .openapi("Order");

// Each page of the order list has at most this many orders (BACK-10). The
// size is fixed, as in the client search: there is no page size in the query.
export const ORDER_PAGE_SIZE = 25 as const;
// 250,000 orders at 25 per page. Keeps absurd page numbers from reaching the
// database, as CUSTOMER_MAX_PAGE does for the client search.
export const ORDER_MAX_PAGE = 10_000 as const;

export const orderListQuerySchema = z.strictObject({
  cliente: z.string().trim().max(100).optional().openapi({
    description:
      "Part of the client's company name, ERP code, or CNPJ (with or without punctuation). Every character is literal: % and _ are ordinary characters, not wildcards. Empty or only spaces is the same as omitting it: every order the user can see.",
    example: "C9001",
  }),
  clienteId: z.uuid().optional().openapi({
    description:
      "Lists only orders of this client (the same id as Order.cliente.id). A client the user cannot see gives an empty page, never an error.",
    example: "7a3c9e21-4b6d-4f80-9c12-5e8d7b6a4f30",
  }),
  status: z.enum(StatusPedido).optional().openapi({
    description: "Lists only orders in this status.",
    example: "RASCUNHO",
  }),
  // The ERP sends the salesperson's name as the code (for example
  // "Patrícia Lins"), so the code is free text, as in the dashboard filter.
  vendedor: z.string().trim().max(100).optional().openapi({
    description:
      "Salesperson code (codigoVendedor from GET /pedidos/vendedores): lists only orders of clients in that portfolio. Only the sales manager and the finance role may send it; a salesperson who sends it gets 403. Empty or only spaces is the same as omitting it: every portfolio.",
    example: "V01",
  }),
  pagina: z.coerce
    .number()
    .int()
    .min(1)
    .max(ORDER_MAX_PAGE)
    .default(1)
    .openapi({
      description: `Page number, from 1 to ${String(ORDER_MAX_PAGE)}. A page past the last one answers 200 with no itens, the real total, and the requested pagina.`,
      example: 1,
    }),
});

export const orderListItemSchema = z
  .strictObject({
    id: z.uuid(),
    numero: z.int().min(1).openapi({
      description: "Sequential order number shown on the screens.",
    }),
    cliente: z.strictObject({
      id: z.uuid(),
      codigoErp: z.string(),
      razaoSocial: z.string(),
    }),
    vendedor: orderSalespersonSchema.openapi({
      description:
        "The client's portfolio: its salesperson code and the name of the active salesperson user with that code, if there is one.",
    }),
    criadoEm: z.iso.datetime(),
    status: z.enum(StatusPedido),
    numeroErp: z.string().nullable().openapi({
      description:
        "ERP order number; null until the ERP returns an order number.",
    }),
    totalCentavos: z.int().min(0),
    criadoPor: userRefSchema.openapi({
      description:
        "The user who opened the draft: the salesperson or the sales manager.",
    }),
  })
  .openapi("OrderListItem");

const orderPageExample = {
  itens: [
    {
      id: "0b6f4f8e-3c1a-4a52-9d7e-2f1c8a9b7d10",
      numero: 42,
      cliente: {
        id: "7a3c9e21-4b6d-4f80-9c12-5e8d7b6a4f30",
        codigoErp: "C9001",
        razaoSocial: "Loja Exemplo Ltda",
      },
      vendedor: { codigoVendedor: "V01", nome: "Patrícia Lima" },
      criadoEm: "2026-12-02T14:30:00.000Z",
      status: "ENVIADO_AO_ERP",
      numeroErp: "E000123",
      totalCentavos: 125_990,
      criadoPor: {
        id: "3f9a2c41-6e8b-4d17-b0a5-9c2e7f1d8a64",
        nome: "Patrícia Lima",
      },
    },
    {
      id: "5d2e7a10-8b4c-4f3e-a1d2-6c9b0e4f7a21",
      numero: 41,
      cliente: {
        id: "c41e8b07-2d9f-4a63-8e15-0f7b3a9d6c52",
        codigoErp: "C9002",
        razaoSocial: "Comercial Modelo SA",
      },
      vendedor: { codigoVendedor: "V02", nome: null },
      criadoEm: "2026-12-01T09:05:00.000Z",
      status: "RASCUNHO",
      numeroErp: null,
      totalCentavos: 0,
      criadoPor: {
        id: "8b1d5e72-0c3a-4f96-a2e8-4d7c6b9f1e05",
        nome: "Rafael Gerente",
      },
    },
  ],
  total: 2,
  pagina: 1,
  tamanhoPagina: ORDER_PAGE_SIZE,
};

export const orderPageSchema = z
  .strictObject({
    itens: z.array(orderListItemSchema).openapi({
      description: "Newest first by creation time, ties by id ascending.",
    }),
    total: z.int().min(0).openapi({
      description: "Number of orders that match the filters.",
    }),
    pagina: z.int().min(1),
    tamanhoPagina: z.literal(ORDER_PAGE_SIZE),
  })
  .openapi("OrderPage", { example: orderPageExample });

// The salespeople the sales manager and finance can filter the order list by.
export const orderSalespeopleSchema = z
  .array(
    orderSalespersonSchema.openapi({
      description:
        "The client's portfolio: its salesperson code and the name of the active salesperson user with that code, if there is one.",
    }),
  )
  .openapi("OrderSalespeople", {
    example: [
      { codigoVendedor: "V01", nome: "Patrícia Lima" },
      { codigoVendedor: "V02", nome: null },
    ],
  });

// Codes of the order rule (422) and status (409) problems. The title and the
// detail are in English (AGENTS.md); the web client shows the prototype's
// texts from the code, never from the detail.
export const ORDER_PROBLEM_CODES = [
  "CLIENTE_BLOQUEADO",
  "CLIENTE_INATIVO",
  "QUANTIDADE_INVALIDA",
  "LIMITE_DE_ITENS",
  "PRODUTO_INATIVO",
  "PRODUTO_NAO_ENCONTRADO",
  "VALOR_ACIMA_DO_PERMITIDO",
  "STATUS_NAO_EDITAVEL",
] as const;

export type OrderProblemCode = (typeof ORDER_PROBLEM_CODES)[number];

// Problem type URI of each code, in the pattern of src/shared/http/problem.ts.
export const ORDER_PROBLEM_TYPES: Record<OrderProblemCode, string> = {
  CLIENTE_BLOQUEADO: "https://distrilux.dev/problems/client-blocked",
  CLIENTE_INATIVO: "https://distrilux.dev/problems/client-inactive",
  QUANTIDADE_INVALIDA: "https://distrilux.dev/problems/invalid-quantity",
  LIMITE_DE_ITENS: "https://distrilux.dev/problems/too-many-items",
  PRODUTO_INATIVO: "https://distrilux.dev/problems/inactive-product",
  PRODUTO_NAO_ENCONTRADO: "https://distrilux.dev/problems/product-not-found",
  VALOR_ACIMA_DO_PERMITIDO: "https://distrilux.dev/problems/amount-too-large",
  STATUS_NAO_EDITAVEL: "https://distrilux.dev/problems/order-not-editable",
};

export const orderProblemSchema = z
  .strictObject({
    type: z.url().openapi({
      example: "https://distrilux.dev/problems/inactive-product",
    }),
    title: z.string().openapi({ example: "Unprocessable Content" }),
    status: z.union([z.literal(409), z.literal(422)]),
    detail: z.string().openapi({
      description: "English explanation for developers; not for the screen.",
    }),
    instance: z.string(),
    requestId: z.string(),
    codigo: z.enum(ORDER_PROBLEM_CODES).openapi({
      description:
        "Stable code of the rule; the web client shows its own text for it. STATUS_NAO_EDITAVEL comes with 409, every other code with 422.",
    }),
    produtoId: z.uuid().optional().openapi({
      description:
        "The product of the line that broke the rule (QUANTIDADE_INVALIDA, PRODUTO_INATIVO, PRODUTO_NAO_ENCONTRADO, and VALOR_ACIMA_DO_PERMITIDO when a line's subtotal is too large).",
    }),
  })
  .openapi("OrderProblem");

export type OrderProblem = z.infer<typeof orderProblemSchema>;
export type OpenDraftBody = z.infer<typeof openDraftBodySchema>;
export type SetItemsBody = z.infer<typeof setItemsBodySchema>;
export type OrderItem = z.infer<typeof orderItemSchema>;
export type OrderStatusChange = z.infer<typeof orderStatusChangeSchema>;
export type Order = z.infer<typeof orderSchema>;
export type OrderListQuery = z.infer<typeof orderListQuerySchema>;
export type OrderListItem = z.infer<typeof orderListItemSchema>;
export type OrderPage = z.infer<typeof orderPageSchema>;
export type OrderSalespeople = z.infer<typeof orderSalespeopleSchema>;
