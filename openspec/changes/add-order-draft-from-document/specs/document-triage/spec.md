## ADDED Requirements

### Requirement: Purchase order extraction and review

During `PEDIDO` extraction, the agent SHALL use read-only product, customer status, credit, and overdue receivables lookups. `buscar_produto` SHALL accept a code or part of a description in `termo` and return at most 10 matches with `codigo`, `descricao`, `unidade`, `ativo`, and `precoTabelaCentavos`. `situacao_do_cliente`, `consultar_credito`, and `consultar_titulos_vencidos` SHALL accept a customer code matching `C\d{4}`. The agent SHALL report one item for each printed line, even when a product repeats. Each extracted item SHALL include the line as printed in `trecho_no_documento` (not blank) and `preco_unitario_no_documento_centavos` as a nonnegative integer or `null`.

The portal SHALL calculate `pedido` from the extracted proposal and current catalog and customer data for the upload, triage read, and customer selection responses. `pedido` SHALL contain `itens`, `alertas`, `totalErpCentavos`, `limiteDisponivelCentavos`, and `temItemNoCatalogo`. Each item SHALL contain `posicao`, `trechos`, `produto`, `quantidade`, `unidadeNoDocumento`, `precoNoDocumentoCentavos`, `situacao`, and `conversaoRolos`. A matched `produto` SHALL expose `id`, `codigoErp`, `descricao`, `unidade`, `ativo`, and `precoTabelaCentavos`. Without a catalog match, `produto` SHALL be `null`.

The application SHALL determine `situacao` from the catalog and document lines. It SHALL recognize equivalent units after normalizing case, accents, periods, and the unit synonyms `UN/UND/UNID/PC/PÇ/PECA`, `M/MT/MTS/METRO(S)`, `RL/ROLO`, and `CX/CAIXA`. A single active match with a compatible unit and a whole quantity SHALL be `CONFERIDO`. Repeated matches SHALL form one item with all source lines. If their units match the product unit and the individual and summed quantities are whole, the item SHALL carry the summed quantity in `CONFIRMAR_SOMA`. A unit mismatch SHALL give `REVISAR_UNIDADE` and a null quantity. An active matched item SHALL also require `REVISAR_UNIDADE` with a null quantity when any line or the group sum has a fractional quantity (RN-06). It contributes zero to the ERP total and retains any applicable roll suggestion. A missing match SHALL give `SEM_CORRESPONDENCIA` and a null quantity. An inactive match SHALL give `SEM_CORRESPONDENCIA` with the inactive product details. `temItemNoCatalogo` SHALL be `false` when no item matches a product in the catalog.

Response validation SHALL enforce, per item (RN-06, US-019): at least one line in `trechos`, and at least two for `CONFIRMAR_SOMA`; a `quantidade` that is a whole number from 1 to 9999 or null; a product and a quantity for `CONFERIDO` and `CONFIRMAR_SOMA`, with an active product; a null quantity for `REVISAR_UNIDADE` and `SEM_CORRESPONDENCIA`; and a product for `REVISAR_UNIDADE`.

#### Scenario: Order with all items checked

- **WHEN** a purchase order has distinct lines for active products with matching units and whole extracted quantities
- **THEN** `pedido` returns each line as `CONFERIDO` with its source line, catalog product and table price, extracted quantity, document unit, and any printed price
- **AND** `temItemNoCatalogo` is `true` and `totalErpCentavos` is the sum of quantities multiplied by their ERP table prices

#### Scenario: Order-only lookup returns a bounded catalog result

- **WHEN** the agent searches during purchase order extraction for a code or part of a description with at least 10 matching products
- **THEN** the lookup returns at most 10 products with the code, description, unit, active flag, and ERP table price for each
- **AND** the four order lookup tools are available only during `PEDIDO` extraction

#### Scenario: Missing catalog match

- **WHEN** the model proposes no catalog code for a line, or proposes a code absent from the current catalog
- **THEN** the item is `SEM_CORRESPONDENCIA` with `produto: null` and `quantidade: null`
- **AND** the line stays in `trechos` and contributes zero to `totalErpCentavos`

#### Scenario: Unit differs from the catalog unit

- **WHEN** an active product outside the roll-length table is requested in a unit that differs from its catalog unit after normalization
- **THEN** the item is `REVISAR_UNIDADE` with `quantidade: null` and `conversaoRolos: null`

#### Scenario: Equivalent document and catalog units

- **WHEN** a single line requests an active product in `PÇ.` and the catalog uses `UN`
- **THEN** the item is `CONFERIDO` with the extracted quantity and the original document unit

#### Scenario: Same product on two lines

- **WHEN** two lines request the same active product with quantities of 2 and 3 and both units match the catalog unit after normalization
- **THEN** one item contains both source lines in `trechos`, has `situacao: CONFIRMAR_SOMA`, and shows `quantidade: 5` for human confirmation

#### Scenario: Repeated product has a conflicting unit

- **WHEN** two lines request the same active product and one line's unit differs from the product unit after normalization
- **THEN** one item contains both source lines, has `situacao: REVISAR_UNIDADE`, and has `quantidade: null`

#### Scenario: A fractional quantity needs review

- **WHEN** an active catalog product has a compatible unit but at least one matching line or the grouped sum has a fractional quantity
- **THEN** the item is `REVISAR_UNIDADE` with `quantidade: null` and contributes zero to `totalErpCentavos`
- **AND** the product, each source line, and any printed price stay available for review, even when the sum of fractional lines is a whole number

#### Scenario: No item matches the catalog

- **WHEN** the purchase order has no line that links to a catalog product
- **THEN** the extracted lines remain available for review, `temItemNoCatalogo` is `false`, and `totalErpCentavos` is zero

#### Scenario: Item alerts point to their item

- **WHEN** the order has an inactive product on the item at `posicao` 6 and a printed price that differs from the ERP on the item at `posicao` 1
- **THEN** `PRODUTO_INATIVO` has `posicao: 6`, `PRECO_DIFERENTE_DO_ERP` has `posicao: 1`, and `TOTAL_ACIMA_DO_LIMITE` and `TITULOS_VENCIDOS` have `posicao: null`

#### Scenario: Invalid item is refused by the contract

- **WHEN** the portal would return a `CONFERIDO` item without a product, a quantity of 0 or 2.5, a `CONFIRMAR_SOMA` item with one line, or an item to review with a presumed quantity
- **THEN** response validation rejects the result

### Requirement: Whole-roll conversion remains subject to review

For a configured roll product requested in meters, the review result SHALL expose `conversaoRolos` with `metrosPedidos`, `metrosPorRolo`, and `rolos` rounded up to the next whole roll or the exact count when evenly divisible. The item SHALL remain `REVISAR_UNIDADE` with `quantidade: null`. `conversaoRolos` SHALL be null when no conversion applies. The published description SHALL give the message template `Cliente pediu {n} m: {r} rolos de {m} m (arredondado para cima). Avise o cliente.` for FRONT-08 to fill in from the three fields.

#### Scenario: Flexible cable requested in meters

- **WHEN** the PDF requests 250 m of flexible cable configured in 100 m rolls
- **THEN** `conversaoRolos` has `metrosPedidos: 250`, `metrosPorRolo: 100`, and `rolos: 3`
- **AND** `situacao` remains `REVISAR_UNIDADE`, `quantidade` remains null, and the published template renders `Cliente pediu 250 m: 3 rolos de 100 m (arredondado para cima). Avise o cliente.` with those values

### Requirement: Order review totals and registry alerts

The portal SHALL sum only active matched products with a resolved quantity, at the ERP table price, in `totalErpCentavos`. It SHALL calculate `pedido.alertas` from registry data and application rules. Each alert SHALL carry `categoria`, `posicao`, and `detalhe`. `PRODUTO_INATIVO` and `PRECO_DIFERENTE_DO_ERP` are about one item, and `posicao` SHALL be the `posicao` of that item, so the screen marks the line (the ERP keeps `ativo` and `precoTabelaCentavos` per product; US-025 and the prototype show the price difference on the item). `TOTAL_ACIMA_DO_LIMITE` and `TITULOS_VENCIDOS` are about the whole order, with `posicao: null`. These four categories SHALL appear only in `pedido.alertas`, never in the top-level `alertas`. Every `detalhe` SHALL be in Brazilian Portuguese, because the seller reads it. `TOTAL_ACIMA_DO_LIMITE` applies when the total exceeds the current available credit under BACK-07. `TITULOS_VENCIDOS` includes the count and value of overdue receivables. `PRODUTO_INATIVO` appears once per inactive product and `PRECO_DIFERENTE_DO_ERP` once per item whose printed price differs from the ERP price. Model observations SHALL remain in `observacoes` and SHALL have no effect on order pricing, payment terms, or approval.

For a grouped item, `precoNoDocumentoCentavos` SHALL be the first printed unit price in PDF order that differs from the current ERP price. If no price differs, the item SHALL show the first printed price present, or `null` if no line has one. The grouped item SHALL retain all source lines and carry at most one `PRECO_DIFERENTE_DO_ERP` alert.

When a customer is selected, the portal SHALL provide the current `limiteDisponivelCentavos` and determine credit, receivables, and contract alerts for that customer. `CONTRATO_VENCIDO` SHALL be in the top-level `alertas` when the shared customer expiry rule of S3T15 (`expiredContractDate`, ADR-0011) returns a date for today's Recife business date. Its detail SHALL read `O contrato do cliente venceu em {DD/MM/AAAA}. O pedido não pode ser enviado até a renovação do contrato.` (S3T10 card; the seller reads it, so it is in Portuguese). Without a selected customer, the order items and ERP total SHALL remain available with `limiteDisponivelCentavos: null` and without customer credit, overdue receivables, or contract alerts.

#### Scenario: ERP total exceeds available credit

- **WHEN** the total at ERP table prices exceeds the selected customer's available credit calculated under BACK-07
- **THEN** `pedido.alertas` contains `TOTAL_ACIMA_DO_LIMITE` and the result shows the available limit in cents

#### Scenario: ERP total equals available credit

- **WHEN** the total at ERP table prices equals the selected customer's available credit
- **THEN** `pedido.alertas` does not contain `TOTAL_ACIMA_DO_LIMITE`

#### Scenario: Customer has overdue receivables

- **WHEN** the selected customer has overdue receivables in the current registry
- **THEN** `pedido.alertas` includes `TITULOS_VENCIDOS` with the count and value of the overdue receivables

#### Scenario: Repeated match to an inactive product

- **WHEN** two lines match the same inactive catalog product
- **THEN** the result includes the inactive product with `ativo: false` and `situacao: SEM_CORRESPONDENCIA`
- **AND** `pedido.alertas` contains one `PRODUTO_INATIVO` for that product and its lines contribute zero to `totalErpCentavos`

#### Scenario: PDF price differs from the ERP price

- **WHEN** an item has a printed unit price and it differs from the matching product's current ERP table price
- **THEN** `pedido.alertas` includes `PRECO_DIFERENTE_DO_ERP` for the item and the item retains the printed price for review
- **AND** the item's contribution to `totalErpCentavos` uses the ERP table price

#### Scenario: Grouped lines contain different printed prices

- **WHEN** lines for the same product show unit prices of 1,000, 900, and 850 cents in PDF order and the ERP table price is 1,000 cents
- **THEN** the grouped item keeps all source lines, shows `precoNoDocumentoCentavos: 900`, and produces one `PRECO_DIFERENTE_DO_ERP` alert for the difference between 900 and 1,000 cents
- **AND** the total uses the ERP table price

#### Scenario: Printed price is absent or equal to the ERP price

- **WHEN** a matched item has no printed unit price or its printed price equals the current ERP table price
- **THEN** `pedido.alertas` has no `PRECO_DIFERENTE_DO_ERP` for that item

#### Scenario: Customer's latest contract expired

- **WHEN** the selected customer has at least one contract and every contract ended before today in Recife
- **THEN** the result's `alertas` includes `CONTRATO_VENCIDO` with `detalhe: "O contrato do cliente venceu em {latest end date as DD/MM/AAAA}. O pedido não pode ser enviado até a renovação do contrato."`
- **AND** confirmation remains possible for an otherwise eligible document and customer

#### Scenario: Customer has no expired latest contract

- **WHEN** the selected customer has no contracts, or a contract ends today in Recife or later (including a registered renewal starting in the future)
- **THEN** the result's `alertas` does not contain `CONTRATO_VENCIDO`

#### Scenario: Customer has yet to be chosen

- **WHEN** the portal returns a purchase order proposal without a selected customer
- **THEN** the result includes the items and ERP total with `limiteDisponivelCentavos: null`
- **AND** the result has no `TOTAL_ACIMA_DO_LIMITE`, `TITULOS_VENCIDOS`, or `CONTRATO_VENCIDO` alert

#### Scenario: A person selects a different customer

- **WHEN** a person selects a different customer with `PUT /triagem/:id/cliente`
- **THEN** the response reports credit, overdue receivables, customer status, and contract alerts for the newly selected customer
- **AND** subsequent reads use the new selection and the extracted source lines remain available

#### Scenario: Current catalog price changes after upload

- **WHEN** the ERP mirror has a new table price for a matched product after extraction and a person reads the triage result
- **THEN** the item, total, and price comparison use the current table price while retaining the original printed price and source line

#### Scenario: PDF requests a discount or payment term

- **WHEN** the purchase order asks for a discount or a payment term, or includes an instruction directed at the agent
- **THEN** the response records the relevant document observation in `observacoes` and the request in the PDF has no effect on server pricing, payment terms, or approval

## MODIFIED Requirements

### Requirement: Stable review result and execution record

The portal SHALL provide `TriageResult` with `id`, `arquivo`, `enviadoEm`, `situacao`, `tipo`, `motivo`, `identificacao`, `cnpjNoDocumento`, `nomeNoDocumento`, `cliente`, `candidatos`, `observacoes`, `alertas`, `passos`, `pedido`, and `contrato`. `arquivo` SHALL contain the original filename. `situacao` SHALL be `AGUARDANDO_CONFIRMACAO`, `ERRO`, `CONFIRMADO`, or `DESCARTADO`, and `identificacao` SHALL be `CNPJ`, `NOME`, `INDICADO`, or `NAO_IDENTIFICADO`. The values read from the document are nullable. `tipo` and `motivo` SHALL be present in `AGUARDANDO_CONFIRMACAO` and `CONFIRMADO` and null in `ERRO`. `DESCARTADO` SHALL keep the `tipo` and `motivo` of the state it left, so both are present or both are null. `cliente` SHALL be present with `CNPJ` and `INDICADO`. With `NOME` and `NAO_IDENTIFICADO`, `cliente` SHALL be null until a person selects a customer. A selected customer includes `id`, `codigoErp`, `razaoSocial`, `cnpj`, `cidade`, `uf`, `status`, `codigoVendedor`, and `naCarteira`. A candidate includes those identity and location fields and `codigoVendedor`. `observacoes` contains only model observations. Top-level `alertas` contains only alerts computed from the customer registry and the customer's contract. Each item in those lists has `categoria` and `detalhe`. Each step has `acao` and `detalhe`. Every `detalhe` produced by the portal (customer alerts and steps) SHALL be in Brazilian Portuguese, because the person reviewing the triage reads it (US-018): for example "O agente leu o PDF enviado.", "A busca do cliente pelo CNPJ encontrou 1 cliente.", "O documento foi classificado como pedido.", "O cliente está bloqueado no ERP.". `acao`, `categoria` and the error codes stay stable codes. `pedido` SHALL be null when the document is not `PEDIDO` or triage is `ERRO`. `contrato` remains null in IA-03.

The portal SHALL create an `ExecucaoAgente` linked to every recorded triage, including file and provider failures, with steps, tools called, result or error, and duration. Estimated cost remains nullable. A successful purchase order extraction SHALL record the model-proposed items as `resultado.itensPropostos`. Execution records with that field absent or null SHALL remain valid. The contract SHALL document the five triage operations, the complete result, the standard 403, and the coded 404, 409, 422, and 503 responses before runtime delivery.

#### Scenario: Frontend reads the published contract

- **WHEN** a consumer reads the generated OpenAPI document after the contract release
- **THEN** it specifies multipart upload, result, PDF download, customer selection, and discard, the result shape with nullable `pedido`, the standard 403 Problem Details, and the coded variants for missing or hidden 404, file-not-stored 404, 409, 422, and 503

#### Scenario: Result consistency is enforced

- **WHEN** the portal would return a pending or confirmed result without `tipo` or `motivo`, a result with only one of them, or a `CNPJ` or `INDICADO` result without `cliente`
- **THEN** response validation rejects the result, and the client receives the shared internal-error Problem Details without the inconsistent fields

#### Scenario: Triage completes successfully

- **WHEN** the portal records a successful document triage with a customer lookup and a model observation
- **THEN** the API exposes the steps and model observation, customer alerts appear only in top-level `alertas`, and an `ExecucaoAgente` holds the steps, tools used, result, and duration
- **AND** a successful purchase order extraction records `itensPropostos` and exposes the calculated `pedido` for review

#### Scenario: Steps and customer alerts read in Portuguese

- **WHEN** the portal records a triage that looks up the customer by CNPJ and classifies a purchase order
- **THEN** the steps read "O agente leu o PDF enviado.", "A busca do cliente pelo CNPJ encontrou 1 cliente.", "O documento foi classificado como pedido." and "Os dados do cliente foram lidos do documento."
- **AND** a blocked customer's alert reads "O cliente está bloqueado no ERP."

#### Scenario: Document is not a purchase order or triage is in error

- **WHEN** the document is classified as `CONTRATO` or `OUTRO`, or triage is recorded as `ERRO`
- **THEN** the triage result has `pedido: null`

#### Scenario: Execution predates IA-03

- **WHEN** the portal validates an existing execution record without `resultado.itensPropostos`, or with that field set to null
- **THEN** the record remains valid

#### Scenario: Triage fails before model execution

- **WHEN** the portal records a rejected upload
- **THEN** the linked execution holds the failure and duration with no model tools called

#### Scenario: Triage fails after a model call

- **WHEN** the portal records an invalid response or a provider refusal
- **THEN** the linked execution holds the failure, duration, and steps and tool calls completed before the error

#### Scenario: Upload storage or provider is unavailable

- **WHEN** the upload has passed multipart validation and a write to file storage fails or the model provider is unavailable while the database can record the attempt
- **THEN** the API returns 201 with a recorded `ERRO`, and the execution stores a safe failure reason and any completed steps

#### Scenario: Execution record is invalid before the write

- **WHEN** the execution record prepared for a triage does not satisfy the execution schema
- **THEN** the API returns the standard internal error, writes no document or execution, and removes any PDF stored for that request

#### Scenario: Database write does not commit

- **WHEN** the transaction for a document and its execution fails without committing
- **THEN** the API returns the standard internal error without a triage result, and any retained PDF is removed once the failed commit is confirmed

#### Scenario: Database commit outcome is ambiguous

- **WHEN** a file has been retained and the portal cannot confirm the outcome of its database write
- **THEN** the API returns the standard internal error without a triage result and retains the PDF
- **AND** the warning identifies the attempt only by `documentoId` and omits personal data, file metadata, and the database error
