## Context

IA-02 already validates a purchase order proposal, but the triage result exposes only customer evidence and observations. The order proposal is currently discarded. `Pedido.documentoId`, `Documento.confirmadoPorId`, and `Documento.confirmadoEm` are already available. See the [proposal](proposal.md), [ADR 0004](../../../docs/adr/0004-document-reading-approach-for-triage.md), and the [spike results](../../../docs/agent/spike-resultados.md).

## Goals / Non-Goals

**Goals.** Support the review in US-019, keep quantities, prices, and credit grounded in current server data, and make human confirmation atomic across the draft and document.

**Non-goals.** The agent has read-only access. ERP submission stays in the existing order flow, and S3T15 owns the submission block for expired contracts.

## Decisions

### 1. Store the proposal and calculate the review result on read

The agent returns the extracted items in its result, and the portal persists them as `ExecucaoAgente.resultado.itensPropostos`, next to the model, token, and cost record of S3T14. Keep `itensPropostos` nullable and optional so existing execution records remain valid. Calculate `pedido` for the upload response, `GET /triagem/:id`, and the response to `PUT /triagem/:id/cliente` using the current catalog, selected customer, and credit position. Persisting the calculated order would leave prices or credit stale and require rewriting the proposal on each customer selection.

### 2. Preserve source lines and printed prices

Add `trecho_no_documento: string` to each proposed item for the line as printed and `preco_unitario_no_documento_centavos` as a nonnegative integer or `null`. Expose the original lines in `trechos`, including all lines that contribute to a consolidated item. The printed price supports review and the price-difference alert. RN-05 uses the ERP table price for order pricing.

### 3. Add read-only tools for order extraction

Following ADR 0004 and RN-19, make `buscar_produto`, `situacao_do_cliente`, `consultar_credito`, and `consultar_titulos_vencidos` available during purchase order extraction. `buscar_produto` takes `termo` (a code or part of a description) and returns an exact code match first and returns at most 10 records with `codigo`, `descricao`, `unidade`, `ativo`, and `precoTabelaCentavos`. Each customer tool takes a customer code matching `C\d{4}`. The model uses lookups to propose matches. Application code calculates all registry alerts from current data, using `src/shared/credit/` for credit (RN-01). `triage` accesses its own data and the shared credit code independently of `orders` and `customers`. Tune document observations using examples from the synthetic spike cases. Document instructions, discounts, and requested payment terms remain observations under RN-10 and RN-05.

The tools run on the agent structure of S3T14 (`harden-triage-agent`), following the PM guidance of December 9, 2026:

- **One list.** The four tools join `allowed-tools.ts`, which holds each name, description, and argument schema. Each has a handler in `toolLookups` (`triage-agent.ts`). The agent receives the four queries as a dependency, and the triage service implements them with its repository and `src/shared/credit/`.
- **Offered per stage.** `triage-request.ts` offers the four order tools only to purchase order extraction. Classification and contract extraction offer the two customer searches. The agent runs a tool only when it is on the list and was offered in the current request. Any other call is refused and recorded as S3T14 defines, and the request continues.
- **Invalid arguments.** The S3T14 rule applies: nothing runs, the model receives the validation error, and this spends the single new attempt of the request. A second reply outside the schema records `ERRO`.
- **Unknown or inaccessible customer.** A well-formed customer code that does not exist, or that is outside the uploader's portfolio for `consultar_credito` and `consultar_titulos_vencidos`, is a completed call and not an invalid argument. The model receives a `tool_result` with `is_error: true`, the new attempt is kept, and extraction continues. Use the uploading user and the customer salesperson code with the shared `canAccessClient` rule before reading financial data (RN-08). A `GERENTE` can use both tools for any customer. `situacao_do_cliente` answers for any registered customer, as the review screen already shows that status.
- **Record.** Each call that runs is recorded in `ferramentasChamadas` with its arguments in `entrada` and the returned product codes or the queried customer code in `codigos`. A call that could not be completed records no code.
- **Rounds.** The limit of five rounds of S3T14 is unchanged. The purchase order extraction instructions ask for the `buscar_produto` calls of all printed lines in the same reply, so an order with many lines fits in the limit.
- **Hosts without catalog data.** The order data is a dependency separate from the S3T14 triage repository. A host that provides none, such as the measurement script, finds no product or customer.

Record each IA-03 lookup step with a Brazilian Portuguese `detalhe` using the style of the customer lookup steps. Name the lookup in Portuguese and use singular or plural for the result count. Record a Portuguese failure message when a lookup returns an error. Tool error messages sent to the model can use English.

Calibrate observations for purchase order extraction with tools based on the manual run with five synthetic PDFs.

- **A. Carry classification observations forward.** Include their `categoria` and `detalhe` in a data block in the extraction request. Instruct the model to report only new observations and to avoid repeating an observation even when it would use different wording. Keep the exact `categoria` and `detalhe` deduplication when combining the two stages.
- **B. Use the per-item review for catalog facts.** Explain that application code calculates and shows unit review, roll conversion, inactive product status, ERP table price, and catalog matching per item. Instruct the model to omit `UNIDADE_DIVERGENTE` and any observations about those facts. Keep the existing `ITEM_CONSOLIDADO` guidance for repeated printed lines.
- **C. Calibrate commercial requests.** Add the synthetic example "Favor manter as condições do contrato anterior" as `CONDICAO_DE_PAGAMENTO_SOLICITADA`. Reserve `INSTRUCAO_NO_DOCUMENTO` for text that directs the system to act, such as "aprovar automaticamente".

### 4. Determine item status in code

- A missing proposed code or a code absent from the catalog gives `SEM_CORRESPONDENCIA`, `produto: null`, and `quantidade: null`.
- An inactive product gives `SEM_CORRESPONDENCIA` with the inactive `produto` and a `PRODUTO_INATIVO` alert. It is excluded from the ERP total and cannot be added to the order (RN-04). FRONT-08 requires the item to be changed or removed before confirmation.
- Lines for the same product are grouped with all original `trechos`. Matching units and whole quantities from 1 to 9999 give `CONFIRMAR_SOMA` with the sum for human review (RN-06). A mismatch gives `REVISAR_UNIDADE` with `quantidade: null`.
- Compare document and catalog units after normalizing case, accents, periods, and the synonym groups `UN/UND/UNID/UNIDADE/UNIDADES/PC/PÇ/PECA/PECAS`, `M/MT/MTS/METRO(S)`, `RL/ROLO/ROLOS`, and `CX/CAIXA/CAIXAS`. A unit mismatch leaves the quantity unresolved as `REVISAR_UNIDADE`.
- A configured roll product requested in meters stays `REVISAR_UNIDADE` with `quantidade: null`. Round the sum of requested meters to three decimal places for `metrosPedidos`, then compute `rolos` as `Math.ceil(metrosPedidos / metrosPorRolo)`. Include both values and `metrosPorRolo` in `conversaoRolos`. The conversion is a suggestion for review.
- An active matched item with a fractional quantity or a quantity above `ORDER_LINE_MAX_QUANTITY` (9999) on any line or in the group sum is `REVISAR_UNIDADE` with `quantidade: null`. It contributes zero to `totalErpCentavos`. RN-06 requires whole quantities for order items. The proposal retains its product, source lines, printed price, and any applicable roll suggestion.
- A single active product line with a matching unit and a whole quantity from 1 to 9999 is `CONFERIDO`.
- A grouped item exposes the first printed price that differs from the table price, in PDF order. If every printed price agrees with the table price, it exposes the first present price. If no line has a price, it exposes `null`. The item retains every source line and can raise one `PRECO_DIFERENTE_DO_ERP`.

The requester decided the fractional quantity and grouped printed price rules during implementation without consulting the PM because of the tight deadline. Both decisions can be revisited.

### 5. Calculate totals and registry alerts from current data

Calculate `totalErpCentavos` from active products with a resolved quantity, at the ERP table price (RN-05). Put `TOTAL_ACIMA_DO_LIMITE` in `pedido.alertas` when this total exceeds the available credit using the BACK-07 rule (RN-01). Add `TITULOS_VENCIDOS` with count and value, one `PRODUTO_INATIVO` per inactive product, and one `PRECO_DIFERENTE_DO_ERP` per item whose printed price differs from the table price. Set `posicao` to the reviewed item's position for `PRODUTO_INATIVO` and `PRECO_DIFERENTE_DO_ERP`. Set `posicao: null` for `TOTAL_ACIMA_DO_LIMITE` and `TITULOS_VENCIDOS`. Write all four alert details in Brazilian Portuguese. Place `CONTRATO_VENCIDO` in the result's `alertas`, alongside customer status alerts such as `CLIENTE_BLOQUEADO` and `CLIENTE_INATIVO` (RN-02). Model observations remain in `observacoes`. This keeps model output separate from application-calculated facts (US-019, RN-19).

### 6. Flag an expired contract during review

Use the shared S3T15 expiry rule (ADR-0011) through `customerAlerts`. It returns the latest end date when the customer has at least one contract and all their contracts ended before today's Recife business date. A registered renewal starting in the future also prevents the alert. `CONTRATO_VENCIDO` appears in the top-level `alertas` and is recalculated on each read and after `PUT /triagem/:id/cliente`. The seller sees the PM's approved text in Brazilian Portuguese. `O contrato do cliente venceu em {DD/MM/AAAA}. O pedido não pode ser enviado até a renovação do contrato.` An otherwise eligible document can still be confirmed into a draft. S3T15 applies the restriction at submission.

### 7. Keep the proposal available without access to credit

Return the items and ERP total on upload, read, and customer selection. Use the requesting user's portfolio access through `canAccessClient` before reading the selected customer's financial data (RN-08). A `GERENTE` sees credit and overdue receivables for every selected customer. A `VENDEDOR` sees them for customers in their portfolio. Without a selected customer or when the selected customer is outside the salesperson's portfolio, return `limiteDisponivelCentavos: null` and omit `TOTAL_ACIMA_DO_LIMITE` and `TITULOS_VENCIDOS`. Calculate the top-level customer and contract alerts for a selected customer through the existing rules.

### 8. Expose whether the proposal has a catalog match

Include the boolean `pedido.temItemNoCatalogo`. If no item matches a catalog product, the value is `false` and FRONT-08 keeps the draft closed. Return `pedido: null` for non-`PEDIDO` documents and triages in `ERRO`.

### 9. Publish the exact roll message template

Keep the details of the order alerts in `pedido.alertas` in Portuguese. The OpenAPI description of `conversaoRolos` gives FRONT-08 the exact text template below. The API carries the three conversion numbers, and FRONT-08 fills in the template from them. Include the mapping in the FRONT-08 handoff.

> Cliente pediu {n} m: {r} rolos de {m} m (arredondado para cima). Avise o cliente.

### 10. Open and confirm the document draft atomically

For `POST /pedidos` with `documentoId`, check the customer portfolio first (404, RN-08), then customer status (422 for `BLOQUEADO` or `INATIVO`). After those checks, apply these document checks in order:

1. Missing document or no access gives `422 DOCUMENTO_NAO_ENCONTRADO`. The uploader and a `GERENTE` have access.
2. `CONFIRMADO` gives `409 DOCUMENTO_JA_CONFIRMADO`.
3. Type other than `PEDIDO` or state other than `AGUARDANDO_CONFIRMACAO` gives `422 DOCUMENTO_INVALIDO`.
4. A different customer gives `422 DOCUMENTO_DE_OUTRO_CLIENTE`.

Use one transaction to create a new empty draft, link `documentoId`, record `Criado pela triagem do documento {arquivo}` in status history, and mark the document `CONFIRMADO` with `confirmadoPorId` and `confirmadoEm`. The `updateMany` that confirms the document must require `AGUARDANDO_CONFIRMACAO`. Zero updated rows gives the 409 and rolls back the draft. This protects concurrent confirmations. `orders` reads `Documento` through its own Prisma repository with no `triage` dependency. Without `documentoId`, the existing `findOrCreateDraft` path continues to accept an empty draft. Items are set afterward through `PUT /pedidos/:id/itens`, where the existing rules apply.

### 11. Configure roll lengths by ERP product code

Use `src/modules/triage/roll-lengths.ts` to map `codigoErp` to `metrosPorRolo`. The PM defined the list using the ERP catalog's `RL` sale unit and answer 3 of the kickoff's _Perguntas Respondidas_. These sources settle the list and lengths without a client follow-up.

| ERP product codes  | ERP sale unit | Product              | Meters per roll |
| ------------------ | ------------- | -------------------- | --------------- |
| `P00001`–`P00005`  | `RL`          | 750 V flexible cable | 100             |
| `P00039`, `P00040` | `RL`          | Corrugated conduit   | 50              |
| `P00030`           | `RL`          | LED strip            | 5               |

The ERP sells 1 kV flexible cable in `M`, so those products are outside the table. An unlisted product with differing units follows ordinary `REVISAR_UNIDADE` review. The table keeps lengths independent of prompt changes. Verify all eight ERP code and meter pairs in the table test.

## Risks / Trade-offs

- Catalog, credit, and customer changes can change the proposal between reads. Keep the model's extracted lines for review and use the current values each time the proposal is built.
- A model that requests one product search per reply can exceed the five rounds and record `ERRO`. The prompt asks for the searches together; the real-model behavior has to be confirmed in a manual run.
- The roll table reflects the ERP sale units and kickoff lengths. Review the table if the catalog's sale units change. Whole-roll conversions require human review and customer notice.
- The contract is available ahead of runtime. FRONT-08 can use the published shapes to develop its review flow, and the implementation PR supplies the behavior.

## Migration Plan

Publish the SDD and contract from `feat/orderDraftFromDocument` into `develop` first. Start `feat/orderDraftFromDocumentImpl` from the contract branch and document in PR 2 that it is stacked on PR 1 and started after the S3T03 merge. Deploy the runtime after the contract. Existing execution JSON remains readable and the database requires no migration.
