## Context

BACK-08 branches from the BACK-07 implementation. BACK-06 defines the shared Order response and OrderProblem envelope. FRONT-05 needs the new submission contract before the runtime workflow is available.

## Goals / Non-Goals

- Part 1 publishes Zod schemas, OpenAPI examples, and the generated document.
- Part 2 implements routing, access checks, ERP interaction, reconciliation, and state changes.

## Decisions

- Reuse the GET order schema for success and the OrderProblem envelope for submission failures. Use distinct schemas for stable codes and required fields, including separate alternatives under shared HTTP statuses. Clients use the code for screen copy. The detail remains in English.
- The public CLIENTE_NAO_ATIVO response uses statusCliente with BLOQUEADO, INATIVO, or NAO_ENCONTRADO. BACK-07 returns statusClienteErp. Part 2 maps that field to statusCliente at the HTTP boundary, translating NAO_ENCONTRADO_NO_ERP to NAO_ENCONTRADO and preserving BLOQUEADO and INATIVO. Part 1 records this mapping in the public contract.
- The public JA_EM_ENVIO response uses statusPedido instead of status in the task table. HttpProblem spreads extensions after standard fields, so a status extension would overwrite the numeric HTTP status in the Problem Details body. The dedicated field preserves status = 409 and follows the statusCliente naming convention. The task table suggests ENVIANDO, but Part 2 acquires the lock only from RASCUNHO, BLOQUEADO_POR_CREDITO, or ERRO_DE_ENVIO. If the lock updates no row and the request does not resolve as a successful reconciliation, the current order can also be ENVIADO_AO_ERP, AGUARDANDO_FINANCEIRO, APROVADO, or RECUSADO. statusPedido therefore uses the full order status enum. This difference was raised with the PM.
- PUT /pedidos/{id}/itens retains 409 STATUS_NAO_EDITAVEL during ENVIANDO and ERRO_DE_ENVIO. The prototype allows edits after a send error. The portal contract blocks those edits because retries with the same submission key must keep the same payload under RN-07, including when the ERP may already have created an order.
- ERP_RECUSOU carries a safe Portuguese motivo whose first character is not uppercase and whose last character is neither a period nor whitespace. Capital letters inside names are allowed. The UI can render it as “Motivo: {motivo}.” The standard detail remains in English.
- Keep the existing portfolio privacy convention: an order outside a salesperson's portfolio answers as an absent order.

- PRECOS_MUDARAM has two forms. A nonempty itens list contains changes between saved and ERP unit prices, with antesCentavos and agoraCentavos for each entry. An empty itens list means individual prices are unchanged, but the submitted totalConfirmadoCentavos is stale. In both cases, novoTotalCentavos is the current amount to confirm.

## Risks / Trade-offs

- The generated contract precedes the live route. FRONT-05 can use it for types and mocks while Part 2 is pending.
- An uncertain ERP response can leave a non-editable order. Part 2 must reconcile and retry using the same submission key.

## Migration Plan

Part 1 publishes the contract in the stacked branch. Part 2 delivers runtime support. Part 1 requires no migration.
