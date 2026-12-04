## Context

BACK-08 branches from the BACK-07 implementation. BACK-06 defines the shared Order response and OrderProblem envelope. FRONT-05 needs the new submission contract before the runtime workflow is available.

## Goals / Non-Goals

- Part 1 publishes Zod schemas, OpenAPI examples, and the generated document.
- Part 2 implements routing, access checks, ERP interaction, reconciliation, and state changes.

## Decisions

- Use the OrderSubmitted schema for success and the OrderProblem envelope for submission failures. Use distinct schemas for stable codes and required fields, including separate alternatives under shared HTTP statuses. Clients use the code for screen copy. The detail remains in English.
- The public CLIENTE_NAO_ATIVO response uses statusCliente with BLOQUEADO, INATIVO, or NAO_ENCONTRADO. BACK-07 returns statusClienteErp. Part 2 maps that field to statusCliente at the HTTP boundary, translating NAO_ENCONTRADO_NO_ERP to NAO_ENCONTRADO and preserving BLOQUEADO and INATIVO. Part 1 records this mapping in the public contract.
- The conflict responses carry statusPedido, not status: HttpProblem (`src/shared/http/problem.ts`) spreads extensions after the standard fields, so a status extension would overwrite the numeric HTTP status. statusPedido follows the statusCliente naming convention.
- Every one of the eight order statuses has exactly one answer (PM decision, BACK-08 review on 2026-12-03); a contract test checks the partition:

  | Order status                                   | Answer                                                        |
  | ---------------------------------------------- | ------------------------------------------------------------- |
  | RASCUNHO, BLOQUEADO_POR_CREDITO, ERRO_DE_ENVIO | The lock is acquired and the submission goes on               |
  | ENVIANDO                                       | 409 JA_EM_ENVIO, statusPedido literal ENVIANDO                |
  | ENVIADO_AO_ERP                                 | 200 OrderSubmitted, the same order, not sent to the ERP again |
  | AGUARDANDO_FINANCEIRO, APROVADO, RECUSADO      | 409 ENVIO_NAO_PERMITIDO, statusPedido one of these three      |

- Note from the squad's criticos.md, recalled by the PM in the BACK-08 review on 03/12: the submission must not accept APROVADO before the approved total is recorded. APROVADO therefore answers ENVIO_NAO_PERMITIDO.
- The 200 has its own schema, OrderSubmitted: status ENVIADO_AO_ERP and a required numeroErp. The generic Order would accept a RASCUNHO with numeroErp null.
- The body is required, and totalConfirmadoCentavos is required in it (PM decision): the request body is `required: true`, consistent with the strict object. Every published example is parsed with its own schema.

### Price check

- Before sending, the server computes the total with the current ERP prices. If it differs from totalConfirmadoCentavos, the server saves the new prices and answers 409 PRECOS_MUDARAM without sending (PM decision). itens may be empty when individual prices are unchanged but the confirmed total is stale; the screen uses totalAnteriorCentavos and novoTotalCentavos.
- Reconciliation and the 200 of an already-sent order skip the price check.
- 503 PRECOS_NAO_CONFERIDOS, with no extra fields: the ERP failed while reading prices, and the order goes back to its previous status.
- 422 PRODUTO_INDISPONIVEL, with produtos `[{ produto, descricao }]` (at least one): a product is missing or inactive in the ERP. Repeating does not help; the screen says which item to remove. Special rule: an order coming from ERRO_DE_ENVIO has its items locked, so it goes to RASCUNHO with a new chaveEnvio, under the rule already in the task; any other order goes back to its previous status.

### Order without items (provisional decision)

- BACK-06 allows a draft with an empty list, and erpNovoPedidoSchema requires at least one item, so sending such an order breaks with no defined answer (raised by Luana in the review of PR #37).
- Adopted the 422 PEDIDO_SEM_ITENS proposed in Luana's review because the current behavior is undefined; waiting for the PM's confirmation, which may change the code's name.
- No extra fields, like PRECOS_NAO_CONFERIDOS.
- Order of the checks, which keeps the partition of the eight statuses: the status is resolved first, then the empty order is checked, then the lock is acquired. ENVIADO_AO_ERP still answers 200, ENVIANDO JA_EM_ENVIO, and AGUARDANDO_FINANCEIRO, APROVADO, and RECUSADO ENVIO_NAO_PERMITIDO. PEDIDO_SEM_ITENS reaches only RASCUNHO, BLOQUEADO_POR_CREDITO, and ERRO_DE_ENVIO, and, being checked before the lock, leaves the order in its status.

### Responses of POST /pedidos/{id}/enviar

| HTTP | codigo                         | Extra fields                                                   |
| ---- | ------------------------------ | -------------------------------------------------------------- |
| 200  | —                              | OrderSubmitted (ENVIADO_AO_ERP, numeroErp)                     |
| 400  | —                              | Malformed id or body                                           |
| 401  | —                              | No valid session                                               |
| 403  | —                              | Role or salesperson cannot submit                              |
| 404  | —                              | Not found or outside the portfolio (RN-08)                     |
| 409  | JA_EM_ENVIO                    | statusPedido: ENVIANDO                                         |
| 409  | ENVIO_NAO_PERMITIDO            | statusPedido: AGUARDANDO_FINANCEIRO, APROVADO, or RECUSADO     |
| 409  | PRECOS_MUDARAM                 | itens (may be empty), totalAnteriorCentavos, novoTotalCentavos |
| 422  | CREDITO_INSUFICIENTE           | credito, totalCentavos, excedenteCentavos                      |
| 422  | CLIENTE_NAO_ATIVO              | statusCliente: BLOQUEADO, INATIVO, or NAO_ENCONTRADO           |
| 422  | ERP_RECUSOU                    | motivo                                                         |
| 422  | PRODUTO_INDISPONIVEL           | produtos: [{ produto, descricao }]                             |
| 422  | PEDIDO_SEM_ITENS (provisional) | —                                                              |
| 502  | ERRO_DE_ENVIO                  | —                                                              |
| 503  | CREDITO_NAO_CONFERIDO          | —                                                              |
| 503  | PRECOS_NAO_CONFERIDOS          | —                                                              |

### Published schemas are tested

- A schema test needs a positive case validated against the generated openapi.json, not only refusals: a schema that refuses everything passes any battery of refusals. The contract tests compile the published schemas with ajv (JSON Schema 2020-12, as OpenAPI 3.1).
- Every example published in openapi.json is validated against the schema it documents (a media type's example or examples against its schema, and a schema's own example against itself). This test would have caught both the motivo pattern and the OrderSubmitted defect.
- A schema derived from a registered strict object is not built with `.extend`: zod-to-openapi publishes `allOf [Order, delta]` with `additionalProperties: false` on the delta, which sees only the delta's properties and refuses every order. OrderSubmitted is a flat strict object with the Order fields, so `additionalProperties: false` covers the full list (found by the developer with ajv on 2026-12-03).

### No regex flags in published schemas

- In this project a regex with a flag must not go into a published schema: zod-to-openapi 9.1.0 copies the flag into the published pattern. The ERP_RECUSOU motivo used `/…/u` and was published as `…$(?![\s\S])/u`, which matched no value, not even its own example. It now uses `/^(?![A-ZÀ-ÖØ-Þ])[\s\S]*[^.\s]$/`, published identical to the source. A contract test compiles the pattern from the generated openapi.json and checks both sides.
- PUT /pedidos/{id}/itens retains 409 STATUS_NAO_EDITAVEL during ENVIANDO and ERRO_DE_ENVIO. The prototype allows edits after a send error. The portal contract blocks those edits because retries with the same submission key must keep the same payload under RN-07, including when the ERP may already have created an order.
- ERP_RECUSOU carries a safe Portuguese motivo whose first character is not uppercase and whose last character is neither a period nor whitespace. Capital letters inside names are allowed. The UI can render it as “Motivo: {motivo}.” The standard detail remains in English.
- Keep the existing portfolio privacy convention: an order outside a salesperson's portfolio answers as an absent order.

- PRECOS_MUDARAM has two forms. A nonempty itens list contains changes between saved and ERP unit prices, with antesCentavos and agoraCentavos for each entry. An empty itens list means individual prices are unchanged, but the submitted totalConfirmadoCentavos is stale. In both cases, novoTotalCentavos is the current amount to confirm.

## Open Questions

- Confirmation of the provisional 422 PEDIDO_SEM_ITENS (see "Order without items"): the PM may change the code's name.

## Risks / Trade-offs

- The generated contract precedes the live route. FRONT-05 can use it for types and mocks while Part 2 is pending.
- An uncertain ERP response can leave a non-editable order. Part 2 must reconcile and retry using the same submission key.

## Migration Plan

Part 1 publishes the contract in the stacked branch. Part 2 delivers runtime support. Part 1 requires no migration.
