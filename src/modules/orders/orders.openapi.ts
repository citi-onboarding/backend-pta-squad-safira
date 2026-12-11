import { z } from "../../shared/http/openapi-zod.js";
import { openApiRegistry } from "../../shared/http/openapi.js";
import {
  ORDER_PAGE_SIZE,
  OPEN_DRAFT_PROBLEM_TYPES,
  openDraftBodySchema,
  openDraftConflictProblemSchema,
  openDraftUnprocessableProblemSchema,
  orderAlreadySendingProblemSchema,
  orderInsufficientCreditProblemSchema,
  orderExpiredContractProblemSchema,
  orderInactiveCustomerProblemSchema,
  orderCreditUnavailableProblemSchema,
  orderPricesChangedProblemSchema,
  orderErpRejectedProblemSchema,
  orderSubmissionFailedProblemSchema,
  orderSubmissionNotAllowedProblemSchema,
  orderProductUnavailableProblemSchema,
  orderPricesUnavailableProblemSchema,
  orderEmptyProblemSchema,
  orderSubmittedSchema,
  submitOrderBodySchema,
  orderIdSchema,
  orderListQuerySchema,
  orderPageSchema,
  orderProblemSchema,
  orderSalespeopleSchema,
  orderSchema,
  setItemsBodySchema,
} from "./orders.schemas.js";

const orderContent = { "application/json": { schema: orderSchema } };

const problemContent = {
  "application/problem+json": { schema: orderProblemSchema },
};

const session = { 401: { description: "No valid session" } };

const notInPortfolio = {
  404: {
    description:
      "Client or order not found in the user's portfolio (the same answer as one that does not exist)",
  },
};

const draftClientId = "6a1f3c2e-8b7d-4e5f-9a0b-1c2d3e4f0001";
const draftProblemExample = {
  instance: "/pedidos",
  requestId: "example-request",
};
const draftUnprocessableExample = {
  ...draftProblemExample,
  title: "Unprocessable Content",
  status: 422,
};

openApiRegistry.registerPath({
  method: "post",
  path: "/pedidos",
  tags: ["Orders"],
  summary: "Open an order draft for a client",
  description:
    "Checks the client portfolio (404) and active status (422) first. Without documentoId, an existing RASCUNHO or BLOQUEADO_POR_CREDITO order for the same client and user answers 200; otherwise a new empty draft answers 201. With documentoId, checks document access, prior confirmation, type and state, then the client. Only the uploader or a GERENTE can use the document. An eligible PEDIDO in AGUARDANDO_CONFIRMACAO always creates a new empty draft and confirms the document in the same transaction. A customer with an expired contract can still confirm a draft. Set the reviewed items through PUT /pedidos/{id}/itens.",
  request: {
    body: {
      content: {
        "application/json": {
          schema: openDraftBodySchema,
          examples: {
            manual: { value: { clienteId: draftClientId } },
            fromDocument: {
              value: {
                clienteId: draftClientId,
                documentoId: "10000000-0000-4000-8000-000000000001",
              },
            },
          },
        },
      },
    },
  },
  responses: {
    200: {
      description:
        "The user's open order for this client, in RASCUNHO or BLOQUEADO_POR_CREDITO",
      content: orderContent,
    },
    201: {
      description:
        "New empty draft. When documentoId is supplied, the document is linked to the draft and marked CONFIRMADO.",
      content: orderContent,
    },
    400: { description: "Malformed body, client ID, or document ID" },
    ...session,
    403: {
      description:
        "The role cannot open orders (finance, administrator, or a salesperson without a salesperson code)",
    },
    ...notInPortfolio,
    409: {
      description:
        "DOCUMENTO_JA_CONFIRMADO: the document is already confirmed.",
      content: {
        "application/problem+json": {
          schema: openDraftConflictProblemSchema,
          examples: {
            alreadyConfirmed: {
              value: openDraftConflictProblemSchema.parse({
                ...draftProblemExample,
                type: OPEN_DRAFT_PROBLEM_TYPES.DOCUMENTO_JA_CONFIRMADO,
                title: "Conflict",
                status: 409,
                detail: "The document is already confirmed.",
                codigo: "DOCUMENTO_JA_CONFIRMADO",
              }),
            },
          },
        },
      },
    },
    422: {
      description:
        "CLIENTE_BLOQUEADO or CLIENTE_INATIVO: the client is not active. DOCUMENTO_NAO_ENCONTRADO: the document is missing or inaccessible. DOCUMENTO_INVALIDO: the document is not a PEDIDO in AGUARDANDO_CONFIRMACAO. DOCUMENTO_DE_OUTRO_CLIENTE: the document belongs to a different client.",
      content: {
        "application/problem+json": {
          schema: openDraftUnprocessableProblemSchema,
          examples: {
            blockedClient: {
              value: openDraftUnprocessableProblemSchema.parse({
                ...draftUnprocessableExample,
                type: OPEN_DRAFT_PROBLEM_TYPES.CLIENTE_BLOQUEADO,
                detail: "The client is blocked and cannot receive a new order.",
                codigo: "CLIENTE_BLOQUEADO",
              }),
            },
            inactiveClient: {
              value: openDraftUnprocessableProblemSchema.parse({
                ...draftUnprocessableExample,
                type: OPEN_DRAFT_PROBLEM_TYPES.CLIENTE_INATIVO,
                detail:
                  "The client is inactive and cannot receive a new order.",
                codigo: "CLIENTE_INATIVO",
              }),
            },
            documentNotFound: {
              value: openDraftUnprocessableProblemSchema.parse({
                ...draftUnprocessableExample,
                type: OPEN_DRAFT_PROBLEM_TYPES.DOCUMENTO_NAO_ENCONTRADO,
                detail: "The document does not exist or is not visible.",
                codigo: "DOCUMENTO_NAO_ENCONTRADO",
              }),
            },
            invalidDocument: {
              value: openDraftUnprocessableProblemSchema.parse({
                ...draftUnprocessableExample,
                type: OPEN_DRAFT_PROBLEM_TYPES.DOCUMENTO_INVALIDO,
                detail:
                  "The document must be a purchase order awaiting confirmation.",
                codigo: "DOCUMENTO_INVALIDO",
              }),
            },
            wrongClient: {
              value: openDraftUnprocessableProblemSchema.parse({
                ...draftUnprocessableExample,
                type: OPEN_DRAFT_PROBLEM_TYPES.DOCUMENTO_DE_OUTRO_CLIENTE,
                detail: "The document belongs to a different client.",
                codigo: "DOCUMENTO_DE_OUTRO_CLIENTE",
              }),
            },
          },
        },
      },
    },
  },
});

openApiRegistry.registerPath({
  method: "get",
  path: "/pedidos",
  tags: ["Orders"],
  summary: "List the orders the signed-in user can see",
  description: `Scope: a salesperson sees the orders of the clients in their own portfolio, plus the portfolios they cover as a vacation substitute (RN-08), including orders the sales manager created for those clients; the sales manager and the finance role see every order. Filters combine. At most ${String(ORDER_PAGE_SIZE)} orders per page, newest first by creation time, ties by id ascending. A page past the last one answers 200 with no itens.`,
  request: { query: orderListQuerySchema },
  responses: {
    200: {
      description: "One page of matching orders",
      content: { "application/json": { schema: orderPageSchema } },
    },
    400: {
      description:
        "Invalid page, status, client search, client id, or salesperson code, or an unknown query parameter",
    },
    ...session,
    403: {
      description:
        "The role cannot read orders (administrator, on any call, or a salesperson without a salesperson code), or a salesperson sent a non-empty vendedor filter",
    },
  },
});

// Registered before /pedidos/{id} so "vendedores" is never read as an order id.
openApiRegistry.registerPath({
  method: "get",
  path: "/pedidos/vendedores",
  tags: ["Orders"],
  summary: "List the salespeople the order list can be filtered by",
  description:
    "For the sales manager and the finance role: the codigoVendedor to send as the vendedor filter of GET /pedidos, with the salesperson's name.",
  responses: {
    200: {
      description: "The salespeople",
      content: { "application/json": { schema: orderSalespeopleSchema } },
    },
    ...session,
    403: {
      description:
        "The role cannot filter orders by salesperson (salesperson or administrator)",
    },
  },
});

openApiRegistry.registerPath({
  method: "get",
  path: "/pedidos/{id}",
  tags: ["Orders"],
  summary: "Get an order with its items, credit position, and history",
  request: { params: orderIdSchema },
  responses: {
    200: { description: "The order", content: orderContent },
    400: { description: "Malformed order id" },
    ...session,
    403: {
      description:
        "The role cannot read orders (administrator, or a salesperson without a salesperson code)",
    },
    ...notInPortfolio,
  },
});

openApiRegistry.registerPath({
  method: "put",
  path: "/pedidos/{id}/itens",
  tags: ["Orders"],
  summary: "Replace an order's items",
  description:
    "Sums lines of the same product, uses the product table price, and recomputes subtotals and the total. A BLOQUEADO_POR_CREDITO order goes back to RASCUNHO.",
  request: {
    params: orderIdSchema,
    body: { content: { "application/json": { schema: setItemsBodySchema } } },
  },
  responses: {
    200: { description: "The order with its new items", content: orderContent },
    400: {
      description:
        "Malformed order id or body (no item list, a line without a valid produtoId, or a quantity that is not a number)",
    },
    ...session,
    403: {
      description:
        "The role cannot change orders (finance, administrator, or a salesperson without a salesperson code)",
    },
    ...notInPortfolio,
    409: {
      description:
        "The order's status does not accept item changes (only RASCUNHO and BLOQUEADO_POR_CREDITO do): codigo STATUS_NAO_EDITAVEL. In ENVIANDO or ERRO_DE_ENVIO, the items must remain unchanged so the same submission key can be reused with the same payload.",
      content: problemContent,
    },
    422: {
      description:
        "An order rule failed: QUANTIDADE_INVALIDA (a summed quantity is not a whole number from 1 to 9999), LIMITE_DE_ITENS (more than 50 lines after the sum), PRODUTO_INATIVO (an inactive product), PRODUTO_NAO_ENCONTRADO (a product that does not exist), or VALOR_ACIMA_DO_PERMITIDO (a subtotal or the order total above 2147483647 cents, the database limit). QUANTIDADE_INVALIDA, PRODUTO_INATIVO, and PRODUTO_NAO_ENCONTRADO carry the produtoId of the line; VALOR_ACIMA_DO_PERMITIDO carries it only when a line's subtotal is too large.",
      content: problemContent,
    },
  },
});

const submissionExamples = {
  JA_EM_ENVIO: orderAlreadySendingProblemSchema.parse({
    type: "https://distrilux.dev/problems/order-already-sending",
    title: "Conflict",
    status: 409,
    detail: "The order is already being sent.",
    instance: "/pedidos/019a0000-0000-7000-8000-000000000001/enviar",
    requestId: "example-request",
    codigo: "JA_EM_ENVIO",
    statusPedido: "ENVIANDO",
  }),
  PRECOS_MUDARAM: orderPricesChangedProblemSchema.parse({
    type: "https://distrilux.dev/problems/order-prices-changed",
    title: "Conflict",
    status: 409,
    detail: "Order prices changed.",
    instance: "/pedidos/019a0000-0000-7000-8000-000000000001/enviar",
    requestId: "example-request",
    codigo: "PRECOS_MUDARAM",
    itens: [
      { produto: "Cabo flexível", antesCentavos: 10000, agoraCentavos: 12500 },
    ],
    totalAnteriorCentavos: 10000,
    novoTotalCentavos: 12500,
  }),
  CREDITO_INSUFICIENTE: orderInsufficientCreditProblemSchema.parse({
    type: "https://distrilux.dev/problems/insufficient-order-credit",
    title: "Unprocessable Content",
    status: 422,
    detail: "The order exceeds the available credit.",
    instance: "/pedidos/019a0000-0000-7000-8000-000000000001/enviar",
    requestId: "example-request",
    codigo: "CREDITO_INSUFICIENTE",
    credito: {
      limiteCreditoCentavos: 10000,
      emAbertoCentavos: 0,
      vencidoCentavos: 0,
      pedidosNaoFaturadosCentavos: 0,
      limiteDisponivelCentavos: 10000,
    },
    totalCentavos: 12500,
    excedenteCentavos: 2500,
  }),
  CONTRATO_VENCIDO: orderExpiredContractProblemSchema.parse({
    type: "https://distrilux.dev/problems/order-contract-expired",
    title: "Unprocessable Content",
    status: 422,
    detail:
      "The customer contract has expired. Renew the contract before submitting the order.",
    instance: "/pedidos/019a0000-0000-7000-8000-000000000001/enviar",
    requestId: "example-request",
    codigo: "CONTRATO_VENCIDO",
    contratoVencidoEm: "2026-12-07",
  }),
  CLIENTE_NAO_ATIVO: orderInactiveCustomerProblemSchema.parse({
    type: "https://distrilux.dev/problems/order-customer-not-active",
    title: "Unprocessable Content",
    status: 422,
    detail: "The order customer is not active.",
    instance: "/pedidos/019a0000-0000-7000-8000-000000000001/enviar",
    requestId: "example-request",
    codigo: "CLIENTE_NAO_ATIVO",
    statusCliente: "NAO_ENCONTRADO",
  }),
  ERP_RECUSOU: orderErpRejectedProblemSchema.parse({
    type: "https://distrilux.dev/problems/erp-rejected-order",
    title: "Unprocessable Content",
    status: 422,
    detail: "The ERP rejected the order.",
    instance: "/pedidos/019a0000-0000-7000-8000-000000000001/enviar",
    requestId: "example-request",
    codigo: "ERP_RECUSOU",
    motivo: "produto Cabo Flexível indisponível",
  }),
  ERRO_DE_ENVIO: orderSubmissionFailedProblemSchema.parse({
    type: "https://distrilux.dev/problems/order-submission-failed",
    title: "Bad Gateway",
    status: 502,
    detail: "The order submission could not be completed.",
    instance: "/pedidos/019a0000-0000-7000-8000-000000000001/enviar",
    requestId: "example-request",
    codigo: "ERRO_DE_ENVIO",
  }),
  ENVIO_NAO_PERMITIDO: orderSubmissionNotAllowedProblemSchema.parse({
    type: "https://distrilux.dev/problems/order-submission-not-allowed",
    title: "Conflict",
    status: 409,
    detail: "The order status does not allow a submission.",
    instance: "/pedidos/019a0000-0000-7000-8000-000000000001/enviar",
    requestId: "example-request",
    codigo: "ENVIO_NAO_PERMITIDO",
    statusPedido: "AGUARDANDO_FINANCEIRO",
  }),
  PRODUTO_INDISPONIVEL: orderProductUnavailableProblemSchema.parse({
    type: "https://distrilux.dev/problems/order-product-unavailable",
    title: "Unprocessable Content",
    status: 422,
    detail: "A product is missing or inactive in the ERP.",
    instance: "/pedidos/019a0000-0000-7000-8000-000000000001/enviar",
    requestId: "example-request",
    codigo: "PRODUTO_INDISPONIVEL",
    produtos: [{ produto: "P9001", descricao: "Cabo flexível" }],
  }),
  PEDIDO_SEM_ITENS: orderEmptyProblemSchema.parse({
    type: "https://distrilux.dev/problems/order-without-items",
    title: "Unprocessable Content",
    status: 422,
    detail: "The order has no items.",
    instance: "/pedidos/019a0000-0000-7000-8000-000000000001/enviar",
    requestId: "example-request",
    codigo: "PEDIDO_SEM_ITENS",
  }),
  PRECOS_NAO_CONFERIDOS: orderPricesUnavailableProblemSchema.parse({
    type: "https://distrilux.dev/problems/order-prices-unavailable",
    title: "Service Unavailable",
    status: 503,
    detail: "The ERP is unavailable for the order price check.",
    instance: "/pedidos/019a0000-0000-7000-8000-000000000001/enviar",
    requestId: "example-request",
    codigo: "PRECOS_NAO_CONFERIDOS",
  }),
  CREDITO_NAO_CONFERIDO: orderCreditUnavailableProblemSchema.parse({
    type: "https://distrilux.dev/problems/order-credit-unavailable",
    title: "Service Unavailable",
    status: 503,
    detail: "The ERP is unavailable for the order credit check.",
    instance: "/pedidos/019a0000-0000-7000-8000-000000000001/enviar",
    requestId: "example-request",
    codigo: "CREDITO_NAO_CONFERIDO",
  }),
};

openApiRegistry.registerPath({
  method: "post",
  path: "/pedidos/{id}/enviar",
  tags: ["Orders"],
  summary: "Submit an order to the ERP",
  description:
    "Available to GERENTE for any portfolio and to VENDEDOR for orders in their own portfolio, plus the portfolios they cover as a vacation substitute. FINANCEIRO and ADMINISTRADOR cannot submit orders. Error details are in English; use codigo for screen copy. The ERP_RECUSOU motivo is supplied in Portuguese.",
  request: {
    params: orderIdSchema,
    body: {
      required: true,
      content: {
        "application/json": {
          schema: submitOrderBodySchema,
          examples: {
            submit: {
              value: submitOrderBodySchema.parse({
                totalConfirmadoCentavos: 10000,
              }),
            },
            confirmPrices: {
              value: submitOrderBodySchema.parse({
                totalConfirmadoCentavos: 12500,
              }),
            },
          },
        },
      },
    },
  },
  responses: {
    200: {
      description:
        "The full order, including numeroErp, when submitted now, found during reconciliation, or already sent (ENVIADO_AO_ERP). Repeating a successful request returns the same order without sending it again.",
      content: {
        "application/json": {
          schema: orderSubmittedSchema,
          example: orderSubmittedSchema.parse({
            id: "019a0000-0000-7000-8000-000000000001",
            numero: 1,
            status: "ENVIADO_AO_ERP",
            cliente: {
              contratoVencidoEm: null,
              id: "019a0000-0000-7000-8000-000000000002",
              codigoErp: "C9001",
              razaoSocial: "Example customer",
              status: "ATIVO",
            },
            vendedor: { codigoVendedor: "V001", nome: "Example salesperson" },
            criadoPor: {
              id: "019a0000-0000-7000-8000-000000000003",
              nome: "Example salesperson",
            },
            itens: [
              {
                produtoId: "019a0000-0000-7000-8000-000000000004",
                codigoErp: "P9001",
                descricao: "Cabo flexível",
                unidade: "UN",
                quantidade: 1,
                precoUnitarioCentavos: 12500,
                subtotalCentavos: 12500,
              },
            ],
            totalCentavos: 12500,
            numeroErp: "P-1001",
            credito: {
              limiteCreditoCentavos: 50000,
              emAbertoCentavos: 0,
              vencidoCentavos: 0,
              pedidosNaoFaturadosCentavos: 12500,
              limiteDisponivelCentavos: 37500,
            },
            disponivelAposPedidoCentavos: 37500,
            historico: [],
            criadoEm: "2026-12-03T12:00:00.000Z",
            atualizadoEm: "2026-12-03T12:01:00.000Z",
          }),
        },
      },
    },
    400: { description: "Malformed order id or submission body" },
    401: { description: "No valid session" },
    403: { description: "The role or salesperson cannot submit orders" },
    404: {
      description:
        "Order not found or outside the user's portfolio (same response, RN-08)",
    },
    409: {
      description:
        "JA_EM_ENVIO: another request is sending the order (statusPedido ENVIANDO). An ENVIANDO order last updated more than three minutes ago is taken over by a new submission, which reconciles it with the ERP first. ENVIO_NAO_PERMITIDO: the order is with finance or decided (statusPedido AGUARDANDO_FINANCEIRO, APROVADO, or RECUSADO). RASCUNHO, BLOQUEADO_POR_CREDITO, and ERRO_DE_ENVIO acquire the lock; ENVIADO_AO_ERP returns 200. PRECOS_MUDARAM: when the total computed with the current ERP prices differs from totalConfirmadoCentavos, the server saves the new prices and does not send. A nonempty itens list reports individual price changes, with antesCentavos and agoraCentavos; an empty list means individual prices are unchanged but totalConfirmadoCentavos is stale. The screen uses totalAnteriorCentavos and novoTotalCentavos, the amount to confirm. Reconciliation and an already-sent order skip the price check. After an inconclusive reconciliation (the scan stopped at its page limit or did not finish), PRECOS_MUDARAM still saves the new prices, but the order stays in ERRO_DE_ENVIO with its items locked, and a new submission with novoTotalCentavos is accepted from there. Do not infer the order status from codigo; read the order (GET /pedidos/{id}).",
      content: {
        "application/problem+json": {
          schema: z.discriminatedUnion("codigo", [
            orderAlreadySendingProblemSchema,
            orderSubmissionNotAllowedProblemSchema,
            orderPricesChangedProblemSchema,
          ]),
          examples: {
            alreadySending: { value: submissionExamples.JA_EM_ENVIO },
            notAllowed: { value: submissionExamples.ENVIO_NAO_PERMITIDO },
            pricesChanged: { value: submissionExamples.PRECOS_MUDARAM },
            staleConfirmation: {
              value: orderPricesChangedProblemSchema.parse({
                ...submissionExamples.PRECOS_MUDARAM,
                detail:
                  "The confirmed total differs from the current order total.",
                itens: [],
              }),
            },
          },
        },
      },
    },
    422: {
      description:
        "CREDITO_INSUFICIENTE, CLIENTE_NAO_ATIVO, CONTRATO_VENCIDO, ERP_RECUSOU, PRODUTO_INDISPONIVEL, or PEDIDO_SEM_ITENS. CONTRATO_VENCIDO is checked after active customer validation and before credit validation, so an expired contract never writes BLOQUEADO_POR_CREDITO, even with insufficient credit. The refusal includes contratoVencidoEm and creates no ERP order. Normally, history records the transition from the previous status to ENVIANDO and back to the previous status, with no separate refusal entry. After inconclusive reconciliation, the order keeps its original chaveEnvio and locked items. The transition from ENVIANDO to ERRO_DE_ENVIO records the reason: Contrato vencido; o envio anterior não pôde ser confirmado no ERP. With CONTRATO_VENCIDO, an order coming from ERRO_DE_ENVIO goes to RASCUNHO with a new chaveEnvio when reconciliation read every ERP page without finding it, as with PRODUTO_INDISPONIVEL. A registered renewal permits submission, including a renewal starting in the future. PEDIDO_SEM_ITENS: the order has no items; it is checked after the status is resolved and before the lock is acquired, so it reaches only RASCUNHO, BLOQUEADO_POR_CREDITO, and ERRO_DE_ENVIO, and the order stays in its status. ENVIADO_AO_ERP still answers 200, ENVIANDO JA_EM_ENVIO, and AGUARDANDO_FINANCEIRO, APROVADO, and RECUSADO ENVIO_NAO_PERMITIDO. No extra fields. PRODUTO_INDISPONIVEL: a product is missing or inactive in the ERP when the prices are read; produtos lists each one to remove, and repeating does not help. The order goes back to its previous status, except an order coming from ERRO_DE_ENVIO, whose items are locked: it goes to RASCUNHO with a new chaveEnvio only when reconciliation read every ERP page without finding it. ERP_RECUSOU returns the order to RASCUNHO with a new chaveEnvio, except after an inconclusive reconciliation or a retried create attempt in the same request: then the order stays in ERRO_DE_ENVIO with the original chaveEnvio and its items locked, because the ERP may already hold it and refuse the repeat. After an inconclusive reconciliation (the scan stopped at its page limit or did not finish), CONTRATO_VENCIDO, CREDITO_INSUFICIENTE, CLIENTE_NAO_ATIVO, and PRODUTO_INDISPONIVEL leave the order in ERRO_DE_ENVIO with its items locked, not in BLOQUEADO_POR_CREDITO, RASCUNHO, or its previous status, because the ERP may already hold it. Do not infer the order status from codigo; read the order (GET /pedidos/{id}).",
      content: {
        "application/problem+json": {
          schema: z.discriminatedUnion("codigo", [
            orderInsufficientCreditProblemSchema,
            orderExpiredContractProblemSchema,
            orderInactiveCustomerProblemSchema,
            orderErpRejectedProblemSchema,
            orderProductUnavailableProblemSchema,
            orderEmptyProblemSchema,
          ]),
          examples: {
            insufficientCredit: {
              value: submissionExamples.CREDITO_INSUFICIENTE,
            },
            expiredContract: { value: submissionExamples.CONTRATO_VENCIDO },
            inactiveCustomer: { value: submissionExamples.CLIENTE_NAO_ATIVO },
            erpRejected: { value: submissionExamples.ERP_RECUSOU },
            productUnavailable: {
              value: submissionExamples.PRODUTO_INDISPONIVEL,
            },
            emptyOrder: { value: submissionExamples.PEDIDO_SEM_ITENS },
          },
        },
      },
    },
    502: {
      description:
        "ERRO_DE_ENVIO: no confirmation after up to three create attempts, deadline exceeded after the ERP create call, failure after order creation in the ERP, or an ERP order whose items differ from the portal order (found by the create or by reconciliation). Except in the case below, the order is in ERRO_DE_ENVIO with no numeroErp, and the history reason names the case. The ERP may already have created the order. When the failure happens after the ERP number was saved, the order is already ENVIADO_AO_ERP with its numeroErp; read the order (GET /pedidos/{id}) for the stored status and ERP number. A deadline exceeded before the create call answers 503 CREDITO_NAO_CONFERIDO, or PRECOS_NAO_CONFERIDOS while the prices are read.",
      content: {
        "application/problem+json": {
          schema: orderSubmissionFailedProblemSchema,
          examples: {
            submissionFailed: { value: submissionExamples.ERRO_DE_ENVIO },
          },
        },
      },
    },
    503: {
      description:
        "CREDITO_NAO_CONFERIDO: the ERP is unavailable and credit could not be verified, or the submission deadline is exhausted before the ERP create call (during reconciliation, the credit check, or while the lock is confirmed for the create). PRECOS_NAO_CONFERIDOS: the ERP failed, or the submission deadline was exhausted, while reading the current prices. This request did not call the ERP create. The order goes back to its previous status, except after an inconclusive or unfinished reconciliation: then it stays in ERRO_DE_ENVIO with its items locked, because an earlier send may already be in the ERP. Do not infer the order status from codigo; read the order (GET /pedidos/{id}). Neither carries extra fields.",
      content: {
        "application/problem+json": {
          schema: z.discriminatedUnion("codigo", [
            orderCreditUnavailableProblemSchema,
            orderPricesUnavailableProblemSchema,
          ]),
          examples: {
            creditUnavailable: {
              value: submissionExamples.CREDITO_NAO_CONFERIDO,
            },
            pricesUnavailable: {
              value: submissionExamples.PRECOS_NAO_CONFERIDOS,
            },
          },
        },
      },
    },
  },
});
