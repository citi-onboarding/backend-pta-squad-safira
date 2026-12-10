---
change_id: add-order-draft-from-document
date: 2026-12-09
status: in-progress
owners: [Beatriz R. de Holanda Cavalcanti]
tags: [triage, orders, credit, IA-03]
related_adrs: [ADR-0004, ADR-0005, ADR-0011]
openspec_change: openspec/changes/add-order-draft-from-document/
---

# Review a purchase order PDF and open a linked draft (IA-03)

## Objective

Let salespeople review the lines of a purchase order PDF against the current catalog and credit position, then confirm the document into a traceable order draft.

## Change made

- Purchase order extraction offers read-only product, customer status, credit, and overdue-receivable lookups. The agent preserves each PDF line and any printed unit price in `ExecucaoAgente.resultado.itensPropostos`.
- Upload, read, and customer selection responses calculate the order review from the saved lines and current catalog and credit data. The response includes the source lines, suggested product and quantity, any roll conversion, and the ERP-priced total. Older executions can still be read when the saved proposal is absent or null.
- Document confirmation uses one database transaction for the new empty order, its initial history, and the confirmation timestamp and user. The status-conditional update lets one request confirm the document. A failed confirmation rolls back the draft and its history.

## Resulting behavior

- A catalog match with an equivalent unit and a whole quantity can be checked immediately. Repeated matching lines retain every source line and present the sum for human confirmation. Unit mismatches, inactive or missing products, and unresolved quantities have their corresponding review states.
- A fractional line quantity or fractional grouped sum gives `REVISAR_UNIDADE` with `quantidade: null` for an active matched product and contributes zero to the ERP total. Order items require whole quantities under RN-06. The review retains the original text and any applicable roll suggestion.
- An item grouped from multiple lines shows the first printed price that differs from the current ERP table price, in PDF order. If none differs, it shows the first printed price present, or null when every line omits it. All source lines remain visible and the item can raise one `PRECO_DIFERENTE_DO_ERP` alert.
- The review uses ERP table prices. The backend calculates available-credit, overdue-title, inactive-product, and price-difference alerts. Discounts and payment instructions from the PDF remain observations. The existing S3T15 contract alert stays in top-level `alertas`. Confirmation remains available to an otherwise eligible active customer with an expired contract.
- `POST /pedidos` with an eligible `documentoId` creates a distinct empty draft, persists its link, and records `Criado pela triagem do documento {arquivo}` in history. A repeated confirmation returns 409 `DOCUMENTO_JA_CONFIRMADO`. The existing manual draft and item-replacement flows remain available.

### PM and implementation review contract

- Seller-facing order lookup steps and alert details use Brazilian Portuguese. The top-level `CONTRATO_VENCIDO` detail reads `O contrato do cliente venceu em {DD/MM/AAAA}. O pedido não pode ser enviado até a renovação do contrato.`
- `PRODUTO_INATIVO` and `PRECO_DIFERENTE_DO_ERP` carry the reviewed item position in `pedido.alertas`. `TOTAL_ACIMA_DO_LIMITE` and `TITULOS_VENCIDOS` carry `posicao: null`.
- Upload, read, and customer selection retain items and the ERP total for a salesperson reviewing a customer outside their portfolio. These responses show a null available limit and omit both financial alerts. The financial tools reject out-of-portfolio lookups for the uploader. Managers have access to both the review data and tools across portfolios.
- Review normalizes `UNIDADE`, `UNIDADES`, `PECAS`, `ROLOS`, and `CAIXAS` and rounds the total requested meters to three decimal places before calculating whole rolls. Any matched active line or grouped quantity above 9999 has `REVISAR_UNIDADE`, a null quantity, and zero contribution to the ERP total.
- Product lookup puts an exact ERP code match first within the 10-result limit. Document confirmation problems use the URI constants in `OPEN_DRAFT_PROBLEM_TYPES`. The roll configuration test covers the eight approved code and length pairs.

## Impact

- **API and frontend.** FRONT-08 receives the order review under `TriageResult.pedido`. E08 can use the printed and table unit prices. The optional `documentoId` and coded confirmation problems were published in the stacked contract PR #66.
- **Database.** Uses the existing execution JSON, document confirmation fields, order foreign key, and history. This change requires zero new migrations.
- **Dependencies and deployment.** Uses the existing Anthropic client, document storage, ERP mirrors, and shared credit implementation. The existing triage environment variables apply.
- **Rollout.** The contract preceded runtime delivery. The SDD and Red tests record the PM decisions and implementation review adjustments before runtime changes.

## Validations executed

The focused Green run passed 37 tests in the two triage suites, including the four tests from Red.

| Command                  | Result                                                                                                                                                                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm format`            | Exit 0. Prettier completed across the repository.                                                                                                                                                                              |
| `pnpm format:check`      | Exit 0. All matched files follow Prettier formatting.                                                                                                                                                                          |
| `pnpm verify`            | Exit 1 after retrying with loopback access. Typecheck and lint passed. Vitest reported 1,799 passed and 1 failed in 98 files. The failed test reported the missing generated `.claude/skills/citi-understanding-check` mirror. |
| `pnpm test:architecture` | Exit 0. All 3 architecture tests passed in 1 file.                                                                                                                                                                             |
| `pnpm spec:validate`     | Exit 0. All 30 items passed in strict mode.                                                                                                                                                                                    |
| `pnpm openapi:check`     | Exit 0. The generated API contract matches the checked-in document.                                                                                                                                                            |
| `pnpm test:coverage`     | Exit 1. Vitest reported 1,799 passed and 1 failed in 98 files, with the same missing mirror. Vitest emitted no coverage percentages.                                                                                           |
| `pnpm build`             | Exit 0. Typecheck and production compilation completed.                                                                                                                                                                        |
| `pnpm test:integration`  | Exit 0. All 248 tests passed in 18 files using PostgreSQL via Testcontainers.                                                                                                                                                  |
| `pnpm test:container`    | Exit 0. Built both images, applied 5 existing migrations, and checked `/health/live`, `/health/ready`, `/openapi.json`, and `/docs/`. The command reported `Production container smoke test passed.`                           |

Host checks used Node.js 24.22.1 and pnpm 12.5.1. The container images used Node.js 22.23.2.

## Related artifacts

- [Proposal](../../openspec/changes/add-order-draft-from-document/proposal.md) and [design](../../openspec/changes/add-order-draft-from-document/design.md).
- [Document triage delta](../../openspec/changes/add-order-draft-from-document/specs/document-triage/spec.md) and [order assembly delta](../../openspec/changes/add-order-draft-from-document/specs/order-assembly/spec.md).
- [Tasks](../../openspec/changes/add-order-draft-from-document/tasks.md) and [OpenAPI](../../openapi.json).
- [ADR 0004](../adr/0004-document-reading-approach-for-triage.md), [ADR 0005](../adr/0005-available-credit-deducts-unbilled-orders.md), and [ADR 0011](../adr/0011-shared-customer-contract-expiry-rule.md).

## Usage

1. Configure the existing triage environment and sign in as a salesperson or manager. Upload a PDF as `arquivo` in a multipart `POST /triagem` and optionally supply `clienteId` before the file.
2. Review `pedido.itens`, alert lists, and the current total. Read with `GET /triagem/:id` and change the customer with `PUT /triagem/:id/cliente` when needed.
3. Confirm using `POST /pedidos` with `clienteId` and `documentoId`. Send reviewed items afterward to `PUT /pedidos/:id/itens` using product IDs and quantities. The order service reads unit prices from the ERP product table.

## Implementation notes

### Model calibration after manual testing

A manual run with the live Anthropic model on five synthetic PDFs found repeated observations across classification and extraction. It also found an extraction observation claiming that 250 m was left unconverted while the item review showed a three-roll suggestion. The model treated "Favor manter as condições do contrato anterior" as an instruction to the system.

The SDD specifies that tool-enabled purchase order extraction receives the classification observations and reports only new ones. Exact duplicates are still discarded when the two stages are combined. The prompt directs the model to leave unit review, roll conversion, inactive status, ERP table price, and catalog matching to the per-item review. The synthetic example assigns the request to keep prior contract terms to `CONDICAO_DE_PAGAMENTO_SOLICITADA`.

### ERP roll table

The PM approved the ERP products sold in `RL`. Lengths come from answer 3 of the kickoff's _Perguntas Respondidas_, which settled the lengths without a separate client confirmation. The ERP sells 1 kV flexible cable by the meter (`M`), so those products are outside the table. [Roll configuration](../../src/modules/triage/roll-lengths.ts)

| ERP code | Product                      | ERP sale unit | Meters per roll |
| -------- | ---------------------------- | ------------- | --------------- |
| `P00001` | 1.5 mm² 750 V flexible cable | `RL`          | 100             |
| `P00002` | 2.5 mm² 750 V flexible cable | `RL`          | 100             |
| `P00003` | 4 mm² 750 V flexible cable   | `RL`          | 100             |
| `P00004` | 6 mm² 750 V flexible cable   | `RL`          | 100             |
| `P00005` | 10 mm² 750 V flexible cable  | `RL`          | 100             |
| `P00039` | ¾-inch corrugated conduit    | `RL`          | 50              |
| `P00040` | 1-inch corrugated conduit    | `RL`          | 50              |
| `P00030` | 5 m 12 V LED strip           | `RL`          | 5               |

The requester decided the fractional quantity and grouped printed price rules without consulting the PM during implementation due to the tight deadline. Both are recorded in design decision 4 for later review.

### Updated IA-02 expectations

| Test                                                                                   | Before                                                                                     | After and rationale                                                                                                                                                                                     |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [triage-request.test.ts](../../src/modules/triage/triage-request.test.ts#L102)         | Production purchase order extraction offered two customer identity searches.               | It offers those two searches plus four IA-03 tools. Classification and contract extraction still use the two identity searches.                                                                         |
| [triage.router.test.ts](../../src/modules/triage/triage.router.test.ts)                | Uploading a classified order whose line had no catalog match returned `pedido: null`.      | The upload shows the unmatched source line with `SEM_CORRESPONDENCIA`, null product and quantity, zero ERP total, and `temItemNoCatalogo: false`. This preserves the source line for the review screen. |
| [triage.integration.test.ts](../../src/modules/triage/triage.integration.test.ts#L234) | The PostgreSQL-backed upload expected `pedido: null` for the same unmatched-line scenario. | It asserts the review proposal and keeps the existing persistence, reopening, and access checks.                                                                                                        |

### Follow-ups and ADR evaluation

- IA-05 / S3T14 owns the structured trace for a call rejected because its tool was absent from the current stage. Coordinate a single tool list per stage and record refusal without arguments or document contents. IA-03 returns a tool error for its invalid arguments or unknown client codes. The IA-02 identity lookup rules retain their existing behavior.
- IA-02 / document storage should reconcile PDFs retained when an external read fails before the execution is recorded. Preserve the existing safeguard for ambiguous database commits.
- Decision 10 uses a single `409 DOCUMENTO_JA_CONFIRMADO` fallback when the conditional `updateMany` updates zero rows. A customer change or discard can also trigger it. Revisit how to distinguish those concurrent changes while preserving rollback.
- Validate the actual document confirmation Problem Details envelopes against the published 409 and 422 schemas at the HTTP boundary.
- A new ADR is not applicable to this consolidation. The implementation uses the existing document reader, storage, shared credit boundary, and contract expiry policy. The application-level review rules and transaction are recorded in the SDD.
