import {
  contractExpiryDateSchema,
  customerContractExpirySchema,
} from "../../shared/contracts/contract-expiry.schemas.js";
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
  .strictObject({ clienteId: z.uuid(), documentoId: z.uuid().optional() })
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
// The ERP has no salesperson code: codigoVendedor holds the salesperson's
// name in the ERP, such as "Patrícia Lins".
const ORDER_SALESPERSON_DESCRIPTION =
  "The client's portfolio: codigoVendedor is the salesperson's name in the ERP, and nome the name of the active salesperson user with that codigoVendedor, if there is one.";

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
      contratoVencidoEm: customerContractExpirySchema,
    }),
    vendedor: orderSalespersonSchema.openapi({
      description: ORDER_SALESPERSON_DESCRIPTION,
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
      "A codigoVendedor from GET /pedidos/vendedores, the salesperson's name in the ERP, which the ERP uses as the code (for example Patrícia Lins); send it URL-encoded. Lists only orders of clients in that portfolio. Only the sales manager and the finance role may send it. A salesperson who sends a non-empty value gets 403. Empty or only spaces is the same as omitting it: every portfolio for the sales manager and finance, the own portfolio, plus the portfolios they cover as a vacation substitute, for a salesperson.",
    example: "Patrícia Lins",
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
      description: ORDER_SALESPERSON_DESCRIPTION,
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
      vendedor: { codigoVendedor: "Patrícia Lins", nome: "Patrícia Lins" },
      criadoEm: "2026-12-02T14:30:00.000Z",
      status: "ENVIADO_AO_ERP",
      numeroErp: "E000123",
      totalCentavos: 125_990,
      criadoPor: {
        id: "3f9a2c41-6e8b-4d17-b0a5-9c2e7f1d8a64",
        nome: "Patrícia Lins",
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
      vendedor: { codigoVendedor: "Juliana Freitas", nome: null },
      criadoEm: "2026-12-01T09:05:00.000Z",
      status: "RASCUNHO",
      numeroErp: null,
      totalCentavos: 0,
      criadoPor: {
        id: "8b1d5e72-0c3a-4f96-a2e8-4d7c6b9f1e05",
        nome: "Fernanda Cavalcanti",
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
        "A portfolio: codigoVendedor is the salesperson's name in the ERP, and nome the name of the active salesperson user with that codigoVendedor, if there is one.",
    }),
  )
  .openapi("OrderSalespeople", {
    description:
      "The portfolios of the clients that have at least one order. One entry per codigoVendedor, ordered by codigoVendedor.",
    example: [
      { codigoVendedor: "Juliana Freitas", nome: null },
      { codigoVendedor: "Patrícia Lins", nome: "Patrícia Lins" },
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

// Problem type URI of each code of POST /pedidos with a document (IA-03),
// in the pattern of ORDER_PROBLEM_TYPES.
export const OPEN_DRAFT_PROBLEM_TYPES = {
  CLIENTE_BLOQUEADO: ORDER_PROBLEM_TYPES.CLIENTE_BLOQUEADO,
  CLIENTE_INATIVO: ORDER_PROBLEM_TYPES.CLIENTE_INATIVO,
  DOCUMENTO_JA_CONFIRMADO:
    "https://distrilux.dev/problems/document-already-confirmed",
  DOCUMENTO_NAO_ENCONTRADO: "https://distrilux.dev/problems/document-not-found",
  DOCUMENTO_INVALIDO: "https://distrilux.dev/problems/invalid-document",
  DOCUMENTO_DE_OUTRO_CLIENTE:
    "https://distrilux.dev/problems/document-for-another-client",
} as const;

const openDraftProblemSchema = orderProblemSchema.omit({ produtoId: true });

export const openDraftConflictProblemSchema = openDraftProblemSchema
  .extend({
    status: z.literal(409),
    codigo: z.literal("DOCUMENTO_JA_CONFIRMADO"),
  })
  .openapi("OpenDraftConflictProblem");

export const openDraftUnprocessableProblemSchema = openDraftProblemSchema
  .extend({
    status: z.literal(422),
    codigo: z.enum([
      "CLIENTE_BLOQUEADO",
      "CLIENTE_INATIVO",
      "DOCUMENTO_NAO_ENCONTRADO",
      "DOCUMENTO_INVALIDO",
      "DOCUMENTO_DE_OUTRO_CLIENTE",
    ]),
  })
  .openapi("OpenDraftUnprocessableProblem");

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

export const submitOrderBodySchema = z
  .strictObject({
    totalConfirmadoCentavos: z.int().min(0).openapi({
      description:
        "The order total the user confirmed on screen. If the total computed with the current ERP prices differs, the order is not sent and PRECOS_MUDARAM answers.",
      example: 12500,
    }),
  })
  .openapi("SubmitOrder");

const submissionProblemSchema = orderProblemSchema.pick({
  type: true,
  title: true,
  detail: true,
  instance: true,
  requestId: true,
});

export const orderAlreadySendingProblemSchema = submissionProblemSchema
  .extend({
    status: z.literal(409),
    codigo: z.literal("JA_EM_ENVIO"),
    statusPedido: z.literal("ENVIANDO").openapi({
      description: "Another request is sending the order.",
    }),
  })
  .openapi("OrderAlreadySendingProblem");

// Statuses that acquire the submission lock. ENVIANDO answers JA_EM_ENVIO,
// ENVIADO_AO_ERP answers 200, and the finance statuses answer
// ENVIO_NAO_PERMITIDO: every one of the eight statuses has one answer.
export const SUBMISSION_LOCK_STATUSES = [
  "RASCUNHO",
  "BLOQUEADO_POR_CREDITO",
  "ERRO_DE_ENVIO",
] as const satisfies readonly (typeof StatusPedido)[keyof typeof StatusPedido][];

export const orderSubmissionNotAllowedProblemSchema = submissionProblemSchema
  .extend({
    status: z.literal(409),
    codigo: z.literal("ENVIO_NAO_PERMITIDO"),
    statusPedido: z
      .enum(["AGUARDANDO_FINANCEIRO", "APROVADO", "RECUSADO"])
      .openapi({
        description:
          "The order is already with finance or decided; it cannot be sent again.",
      }),
  })
  .openapi("OrderSubmissionNotAllowedProblem");

export const orderInsufficientCreditProblemSchema = submissionProblemSchema
  .extend({
    status: z.literal(422),
    codigo: z.literal("CREDITO_INSUFICIENTE"),
    credito: creditPositionSchema,
    totalCentavos: z.int().min(0),
    excedenteCentavos: z.int().positive(),
  })
  .openapi("OrderInsufficientCreditProblem");

export const orderExpiredContractProblemSchema = submissionProblemSchema
  .extend({
    status: z.literal(422),
    codigo: z.literal("CONTRATO_VENCIDO"),
    contratoVencidoEm: contractExpiryDateSchema.openapi({
      description:
        "End date (YYYY-MM-DD) of the customer's latest contract, which ended before today in America/Recife. Submission is allowed again once a renewal is registered, including one starting in the future.",
    }),
  })
  .openapi("OrderExpiredContractProblem");

export const orderInactiveCustomerProblemSchema = submissionProblemSchema
  .extend({
    status: z.literal(422),
    codigo: z.literal("CLIENTE_NAO_ATIVO"),
    statusCliente: z.enum(["BLOQUEADO", "INATIVO", "NAO_ENCONTRADO"]),
  })
  .openapi("OrderInactiveCustomerProblem");

export const orderCreditUnavailableProblemSchema = submissionProblemSchema
  .extend({
    status: z.literal(503),
    codigo: z.literal("CREDITO_NAO_CONFERIDO"),
  })
  .openapi("OrderCreditUnavailableProblem");

export const orderPricesChangedProblemSchema = submissionProblemSchema
  .extend({
    status: z.literal(409),
    codigo: z.literal("PRECOS_MUDARAM"),
    itens: z
      .array(
        z.strictObject({
          produto: z.string().min(1).openapi({
            description: "Product label shown in the price confirmation.",
          }),
          antesCentavos: z.int().min(0),
          agoraCentavos: z.int().min(0),
        }),
      )
      .openapi({
        description:
          "Changed ERP prices with previous and current values. Empty if individual prices are unchanged and the submitted confirmation total is stale.",
      }),
    totalAnteriorCentavos: z.int().min(0).openapi({
      description:
        "With an empty itens list, the totalConfirmadoCentavos that was sent; otherwise the order total before the new prices were saved.",
    }),
    novoTotalCentavos: z.int().min(0),
  })
  .openapi("OrderPricesChangedProblem");

export const orderErpRejectedProblemSchema = submissionProblemSchema
  .extend({
    status: z.literal(422),
    codigo: z.literal("ERP_RECUSOU"),
    motivo: z
      .string()
      .regex(
        // No flag: zod-to-openapi copies a flag into the published pattern
        // (design: "No regex flags in published schemas").
        /^(?![A-ZÀ-ÖØ-Þ])[\s\S]*[^.\s]$/,
        "Do not start with an uppercase letter or end with a period or whitespace.",
      )
      .openapi({
        description:
          "Portuguese reason that starts without an uppercase letter and ends without a period or whitespace.",
        example: "produto Cabo Flexível indisponível",
      }),
  })
  .openapi("OrderErpRejectedProblem");

// The 200 of a submission: only a sent order with its ERP number. A flat
// object, not orderSchema.extend: extending a registered strict object
// publishes allOf [Order, delta] with additionalProperties: false on the
// delta, which refuses every order (design: "Published schemas are tested").
export const orderSubmittedSchema = z
  .strictObject({
    ...orderSchema.shape,
    status: z.literal("ENVIADO_AO_ERP"),
    numeroErp: z.string().min(1).openapi({ description: "ERP order number." }),
  })
  .openapi("OrderSubmitted");

export const orderPricesUnavailableProblemSchema = submissionProblemSchema
  .extend({
    status: z.literal(503),
    codigo: z.literal("PRECOS_NAO_CONFERIDOS"),
  })
  .openapi("OrderPricesUnavailableProblem");

// An order without items is never sent (PM decision, 2026-12-05): the ERP's
// new-order schema requires at least one item.
export const orderEmptyProblemSchema = submissionProblemSchema
  .extend({
    status: z.literal(422),
    codigo: z.literal("PEDIDO_SEM_ITENS"),
  })
  .openapi("OrderEmptyProblem");

export const orderProductUnavailableProblemSchema = submissionProblemSchema
  .extend({
    status: z.literal(422),
    codigo: z.literal("PRODUTO_INDISPONIVEL"),
    produtos: z
      .array(
        z.strictObject({
          produto: z.string().min(1).openapi({
            description:
              "ERP product code; the label is in descricao. In PRECOS_MUDARAM, produto is the label.",
            example: "P9001",
          }),
          descricao: z.string().min(1),
        }),
      )
      .min(1)
      .openapi({
        description:
          "Products missing or inactive in the ERP; the user must remove them.",
      }),
  })
  .openapi("OrderProductUnavailableProblem");

export const orderSubmissionFailedProblemSchema = submissionProblemSchema
  .extend({
    status: z.literal(502),
    codigo: z.literal("ERRO_DE_ENVIO"),
  })
  .openapi("OrderSubmissionFailedProblem");
