## Context

BACK-08 branches from the BACK-07 implementation. BACK-06 defines the shared Order response and OrderProblem envelope. FRONT-05 needs the new submission contract before the runtime workflow is available.

## Goals / Non-Goals

- Part 1 publishes Zod schemas, OpenAPI examples, and the generated document.
- Part 2 implements routing, access checks, ERP interaction, reconciliation, and state changes.

## Decisions

- Reuse the GET order schema for success and the OrderProblem envelope for submission failures. Use distinct schemas for stable codes and required fields, including separate alternatives under shared HTTP statuses. Clients use the code for screen copy. The detail remains in English.
- The public CLIENTE_NAO_ATIVO response uses statusCliente with BLOQUEADO, INATIVO, or NAO_ENCONTRADO. BACK-07 returns statusClienteErp. Part 2 maps that field to statusCliente at the HTTP boundary, translating NAO_ENCONTRADO_NO_ERP to NAO_ENCONTRADO and preserving BLOQUEADO and INATIVO. Part 1 records this mapping in the public contract.
- The public JA_EM_ENVIO response uses statusPedido instead of status in the task table. HttpProblem spreads extensions after standard fields, so a status extension would overwrite the numeric HTTP status in the Problem Details body. The dedicated field preserves status = 409 and follows the statusCliente naming convention. The task table suggests ENVIANDO, but Part 2 acquires the lock only from RASCUNHO, BLOQUEADO_POR_CREDITO, or ERRO_DE_ENVIO. The PM decided that ENVIADO_AO_ERP returns the same 200 and full Order with numeroErp as a new send or a successful reconciliation. A repeat must not send the order to the ERP again. JA_EM_ENVIO describes a competing send in ENVIANDO and currently also applies when the lock excludes AGUARDANDO_FINANCEIRO, APROVADO, or RECUSADO. statusPedido reports the actual order status.
- PUT /pedidos/{id}/itens retains 409 STATUS_NAO_EDITAVEL during ENVIANDO and ERRO_DE_ENVIO. The prototype allows edits after a send error. The portal contract blocks those edits because retries with the same submission key must keep the same payload under RN-07, including when the ERP may already have created an order.
- ERP_RECUSOU carries a safe Portuguese motivo whose first character is not uppercase and whose last character is neither a period nor whitespace. Capital letters inside names are allowed. The UI can render it as “Motivo: {motivo}.” The standard detail remains in English.
- Keep the existing portfolio privacy convention: an order outside a salesperson's portfolio answers as an absent order.

- Part 2 locks and reconciles before calling BACK-07. Credit is checked on each request that reaches that step, against the saved total, before refreshing prices. If ERP prices changed and the confirmation is missing or mismatched, save the new prices and return PRECOS_MUDARAM. If an explicit confirmation differs from the current total, return PRECOS_MUDARAM even when no individual price changed.
- Restore the previous status recorded in the lock transition's de field after a pre-submission failure that requires restoration. This includes BLOQUEADO_POR_CREDITO, which the lock accepts even though the task's parenthetical lists only RASCUNHO and ERRO_DE_ENVIO. BACK-07 owns the insufficient-credit transition.

- Technical failures before the ERP create call restore the previous order status and answer 503 CREDITO_NAO_CONFERIDO. This includes the submission deadline being exhausted during reconciliation, the credit check, or the price read. No create was attempted, so marking the order ERRO_DE_ENVIO would trigger up to five unnecessary reconciliation reads on the next attempt. Once create has been called, failures with uncertain outcomes answer 502 ERRO_DE_ENVIO because the ERP may already have created the order. A definitive ERP 422 refusal keeps its dedicated draft-restoration and key-rotation behavior.

- PRECOS_MUDARAM has two forms. A nonempty itens list contains changes between saved and ERP unit prices, with antesCentavos and agoraCentavos for each entry. An empty itens list means individual prices are unchanged, but the submitted totalConfirmadoCentavos is stale. In both cases, novoTotalCentavos is the current amount to confirm.

- A retry from ERRO_DE_ENVIO or stale ENVIANDO can become editable only with a fresh submission key after reconciliation completes without finding the order. When BACK-07 blocks credit, BACK-08 supplies the replacement key to the existing conditional write so the status, key, and single history entry are committed together.

- The BACK-07 credit calculation is unchanged. BACK-08 alone decides whether to supply an optional replacement key to conferirCredito, and the existing BACK-07 repository transaction persists it with the credit block and its history entry. Existing callers that omit the key retain their behavior.
- A direct ERRO_DE_ENVIO retry restores ERRO_DE_ENVIO on inactive customer, changed prices, or pre-create failure. A stale ENVIANDO retry can restore RASCUNHO or BLOQUEADO_POR_CREDITO from its stored history for those same outcomes, so the shared finalization path also rotates the key for those editable destinations after a completed reconciliation miss. A reconciliation failure itself does not authorize rotation.

## Open Questions

- PM: Should there be a dedicated code for ERP unavailability during the price read? The published contract currently reuses 503 CREDITO_NAO_CONFERIDO, whose name describes credit verification rather than price retrieval. A missing catalog product is another reason for a distinct code: the same 503 repeats on every retry and gives the user no indication that the item must be removed.

- PM: Should a subsequent request require confirmation after updated prices have been saved? Under the current task rule, a request without totalConfirmadoCentavos can proceed when ERP prices match the saved prices, despite the statement that the seller must confirm the new total. Part 2 follows the current rule without adding stored confirmation state or a migration.

- PM: Should AGUARDANDO_FINANCEIRO, APROVADO, and RECUSADO use a separate conflict code? They currently return 409 JA_EM_ENVIO with the actual statusPedido even though another submission is not necessarily running.

## Risks / Trade-offs

- The generated contract precedes the live route. FRONT-05 can use it for types and mocks while Part 2 is pending.
- An uncertain ERP response can leave a non-editable order. Part 2 must reconcile and retry using the same submission key.

## Migration Plan

Part 1 publishes the contract in the stacked branch. Part 2 delivers runtime support. Part 1 requires no migration.
