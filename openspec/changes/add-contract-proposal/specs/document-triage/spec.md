## ADDED Requirements

### Requirement: Contract proposal for review

For a document classified as `CONTRATO`, the portal SHALL extract a contract proposal and return it as `contrato` in the triage result. The proposal SHALL have:

- `numero`;
- `cliente` with `id`, `codigoErp`, and `razaoSocial` of the selected customer, or null;
- `inicio` and `fim` as `YYYY-MM-DD`, and `fimCalculadoPelaVigencia`;
- `avisoPrevioDias` and `renovacaoAutomatica`;
- `prazoPagamentoDias` (nullable) and `prazoPagamentoNoDocumento` (the printed text, nullable);
- `volumeMinimoCentavos` (nullable) and `temAditivo`;
- `antecedenciaAvisoDias`, always 30, since the document is never the source of the lead time (question 19 of 08/12);
- `dataLimiteAviso`;
- `trechos` with `fim`, `avisoPrevio`, `renovacao`, `prazoPagamento`, and `volumeMinimo`, each a source excerpt of at most 300 characters or null;
- `alertas`.

The model MAY leave the payment term, the minimum volume, and any excerpt null, and MUST NOT invent them. An excerpt only supports the review, so a longer excerpt from the model MUST NOT turn the triage into `ERRO`: the portal SHALL keep its first 300 characters. With an addendum in the same document, the proposal SHALL report the term and conditions of the latest addendum and `temAditivo: true` (US-020, criterion 4). Nothing SHALL be saved by the triage (RN-10).

The portal SHALL read the model's contract number without leading or trailing whitespace, in the proposal and in every registry check, and the number SHALL NOT be empty. The model's notice period SHALL be an integer from 0 through 3650 days, the same limit as saving a contract, and its term in months, when present, an integer from 1 through 120. The model's dates (`inicio`, `fim`, and `data_base_vigencia`) SHALL be from 1900-01-01 through 2100-12-31, so code can compute the end and the deadline from them, and its minimum volume, when present, SHALL be at most 2147483647 cents, the limit for saving a contract. An answer outside these limits SHALL be handled like any answer outside the schema: one new attempt, then `ERRO`.

#### Scenario: Contract number with surrounding spaces

- **WHEN** the model reports `numero: " CT-001 "` and a contract `CT-001` is registered
- **THEN** `contrato.numero` is `CT-001` and `contrato.alertas` includes `CONTRATO_JA_CADASTRADO`

#### Scenario: Notice period or term above its limit

- **WHEN** the model reports a notice period above 3650 days or a term above 120 months
- **THEN** the portal asks for the answer once more; a valid second answer gives `AGUARDANDO_CONFIRMACAO`, and a second answer outside the limits records `ERRO`, and both the upload and every later read return the recorded triage without an HTTP 500

#### Scenario: Date outside the supported years

- **WHEN** the model reports a date before 1900-01-01 or after 2100-12-31, an empty contract number, or a minimum volume above 2147483647 cents
- **THEN** the portal asks for the answer once more; a second answer outside the limits records `ERRO`, and both the upload and every later read return the recorded triage without an HTTP 500

#### Scenario: Contract with a printed end date

- **WHEN** a manager uploads a contract that states its start, its end, a 60-day notice period, and automatic renewal
- **THEN** `contrato` returns those dates as `YYYY-MM-DD`, `fimCalculadoPelaVigencia: false`, `avisoPrevioDias: 60`, `renovacaoAutomatica: true`, `antecedenciaAvisoDias: 30`, and the excerpts the model read

#### Scenario: Excerpt longer than 300 characters

- **WHEN** the model reports a renewal excerpt of 301 characters
- **THEN** the triage is not `ERRO`, and `contrato.trechos.renovacao` holds the first 300 characters of that excerpt

#### Scenario: Contract without minimum volume

- **WHEN** the contract states no minimum monthly volume
- **THEN** `contrato.volumeMinimoCentavos` is null and no zero is proposed

#### Scenario: Contract with an addendum

- **WHEN** the document holds a contract and its first addendum, which extends the term
- **THEN** `contrato` reports the addendum's term and `temAditivo: true`

#### Scenario: Selected customer in the proposal

- **WHEN** a person selects the customer with `PUT /triagem/:id/cliente`
- **THEN** `contrato.cliente` carries that customer's `id`, `codigoErp`, and `razaoSocial`

### Requirement: Contract dates computed by code

The portal SHALL compute every contract date in code, never take it from the model as computed (RN-19). When the document states the term only as a duration in months, the model SHALL report `vigencia_meses` and `data_base_vigencia`. The code SHALL compute `fim` as the base date plus N calendar months minus one day, using the last day of the month when the day does not exist, and set `fimCalculadoPelaVigencia: true`. This rule is provisional and SHALL live in one function. `dataLimiteAviso` SHALL be `fim` minus `avisoPrevioDias` calendar days (RN-11), using the shared notice deadline rule. Dates written in words SHALL be reported as `YYYY-MM-DD`.

#### Scenario: Term stated in months

- **WHEN** the contract states "vigência de 12 meses a contar de 15/01/2026" with a 30-day notice period
- **THEN** `contrato.fim` is `2027-01-14`, `fimCalculadoPelaVigencia` is true, and `dataLimiteAviso` is `2026-12-15`

#### Scenario: Dates written in words

- **WHEN** the contract states its term as "de primeiro de março de dois mil e vinte e seis a vinte e oito de fevereiro de dois mil e vinte e sete"
- **THEN** `contrato.inicio` is `2026-03-01` and `contrato.fim` is `2027-02-28`

#### Scenario: Spike contract with a past notice deadline

- **WHEN** a spike contract's computed `dataLimiteAviso` is `2026-11-24`
- **THEN** the proposal returns `dataLimiteAviso: "2026-11-24"`, and the saved contract is `PRAZO_DE_AVISO_VENCIDO` while its term has not ended

### Requirement: Payment term normalized by code

The portal SHALL keep the payment term as printed in `prazoPagamentoNoDocumento` and normalize `prazoPagamentoDias` in code:

- "à vista" (any letter case, with or without accents) SHALL give 0;
- a text with exactly one whole number, followed by "dias", "dd", or "ddl" (any letter case), optionally with the number in words in parentheses between them, such as "30 (trinta) dias", SHALL give that number;
- business days ("30 dias úteis") are not calendar days, so they SHALL give null and the alert `PRAZO_DE_PAGAMENTO_A_CONFERIR`;
- any other text SHALL give null and the alert `PRAZO_DE_PAGAMENTO_A_CONFERIR`: several numbers, such as an installment schedule, a number of installments ("em 3 parcelas"), a day of the month ("todo dia 10"), or no number;
- an absent term SHALL give null and no alert.

#### Scenario: Thirty days

- **WHEN** the contract states "30 dias"
- **THEN** `prazoPagamentoDias` is 30 and `prazoPagamentoNoDocumento` is "30 dias"

#### Scenario: Cash payment

- **WHEN** the contract states "à vista"
- **THEN** `prazoPagamentoDias` is 0

#### Scenario: Number of installments or day of the month

- **WHEN** the contract states "Pagamento em 3 parcelas mensais" or "Vencimento todo dia 10"
- **THEN** `prazoPagamentoDias` is null and `contrato.alertas` includes `PRAZO_DE_PAGAMENTO_A_CONFERIR`

#### Scenario: Business days

- **WHEN** the contract states "30 dias úteis"
- **THEN** `prazoPagamentoDias` is null and `contrato.alertas` includes `PRAZO_DE_PAGAMENTO_A_CONFERIR`

#### Scenario: Installment schedule

- **WHEN** the contract states "30/60/90"
- **THEN** `prazoPagamentoDias` is null, `prazoPagamentoNoDocumento` is "30/60/90", and `contrato.alertas` includes `PRAZO_DE_PAGAMENTO_A_CONFERIR` with "Confira o prazo de pagamento: o contrato diz "30/60/90"."

### Requirement: Contract registry alerts

The portal SHALL compute `contrato.alertas` in code from current data on every read, with `categoria` and a `detalhe` in Brazilian Portuguese:

- `CONTRATO_JA_CADASTRADO` ("Já existe um contrato com o número {numero}.") when a contract with that number is already registered and was not saved from this triage's document;
- `CONTRATO_LIDO_JA_TERMINOU` ("A vigência deste contrato terminou em {DD/MM/AAAA}.") when `fim` is before today in Recife;
- `PRAZO_DE_PAGAMENTO_A_CONFERIR` when the payment term could not be normalized.

These categories SHALL appear only in `contrato.alertas`. `CONTRATO_VENCIDO` SHALL stay in the result's top-level `alertas`. Model observations SHALL stay in `observacoes`.

#### Scenario: Number already registered

- **WHEN** a contract with the proposed number was saved before the triage is read
- **THEN** `contrato.alertas` includes `CONTRATO_JA_CADASTRADO` with "Já existe um contrato com o número {numero}."

#### Scenario: Triage reopened after its contract was saved

- **WHEN** a sales manager saves the reviewed contract with this triage's `documentoId`, then reads the triage again
- **THEN** `contrato.alertas` does not include `CONTRATO_JA_CADASTRADO` for that contract

#### Scenario: Term already over

- **WHEN** the proposed `fim` is before today in Recife
- **THEN** `contrato.alertas` includes `CONTRATO_LIDO_JA_TERMINOU` with the end date as DD/MM/AAAA

### Requirement: Read-only contract number lookup

During contract extraction the model SHALL have the read-only tool `consultar_contratos` besides the customer tools. Its input SHALL be `{ numero }`, and it SHALL answer only `{ numero, cadastrado }`. The tool SHALL NOT write, and it SHALL NOT expose other contract data (RN-19, ADR 0004). The execution record SHALL count each call like the other tools: the looked-up number as the input, 1 result when the number is registered and 0 otherwise, and no customer codes.

The allowed tool list SHALL be the list offered in each model request. `consultar_contratos` SHALL be allowed only in the contract extraction request. A call to it during classification or purchase order extraction SHALL be refused like any tool outside the allowed list: nothing runs, the model receives an error result, and the execution records the call as refused with a step. Arguments outside its schema SHALL be handled like those of the customer tools: nothing is looked up, the model receives the validation error, and this counts as the single new attempt of the request.

#### Scenario: Model checks a number

- **WHEN** the model calls `consultar_contratos` with a registered number
- **THEN** the tool answers `cadastrado: true` and nothing else about the contract, and the execution records the call with the number as input, 1 result, and no customer codes

#### Scenario: Model checks a number outside a contract extraction

- **WHEN** the model calls `consultar_contratos` while classifying a document or extracting a purchase order
- **THEN** nothing is looked up, the model receives an error result for that request, the execution records the call as refused with a step, and the request continues to its answer

#### Scenario: Model checks a number with invalid arguments

- **WHEN** the model calls `consultar_contratos` during contract extraction with arguments outside its schema
- **THEN** nothing is looked up, the model receives the validation error, and this counts as the single new attempt of the request: the triage continues with a valid reply, and a second reply outside the schema records `ERRO`

## MODIFIED Requirements

### Requirement: Stable review result and execution record

The portal SHALL provide `TriageResult` with `id`, `arquivo`, `enviadoEm`, `situacao`, `tipo`, `motivo`, `identificacao`, `cnpjNoDocumento`, `nomeNoDocumento`, `cliente`, `candidatos`, `observacoes`, `alertas`, `passos`, `pedido`, and `contrato`. `arquivo` SHALL contain the original filename. `situacao` SHALL be `AGUARDANDO_CONFIRMACAO`, `ERRO`, `CONFIRMADO`, or `DESCARTADO`, and `identificacao` SHALL be `CNPJ`, `NOME`, `INDICADO`, or `NAO_IDENTIFICADO`. The values read from the document are nullable. `tipo` and `motivo` SHALL be present in `AGUARDANDO_CONFIRMACAO` and `CONFIRMADO` and null in `ERRO`. `DESCARTADO` SHALL keep the `tipo` and `motivo` of the state it left, so both are present or both are null. `cliente` SHALL be present with `CNPJ` and `INDICADO`. With `NOME` and `NAO_IDENTIFICADO`, `cliente` SHALL be null until a person selects a customer. A selected customer includes `id`, `codigoErp`, `razaoSocial`, `cnpj`, `cidade`, `uf`, `status`, `codigoVendedor`, and `naCarteira`. A candidate includes those identity and location fields and `codigoVendedor`. `observacoes` contains only model observations. Top-level `alertas` contains only alerts computed from the customer registry and the customer's contract. Each item in those lists has `categoria` and `detalhe`. Each step has `acao` and `detalhe`. Every `detalhe` produced by the portal (customer alerts and steps) SHALL be in Brazilian Portuguese, because the person reviewing the triage reads it (US-018): for example "O agente leu o PDF enviado.", "A busca do cliente pelo CNPJ encontrou 1 cliente.", "O documento foi classificado como pedido.", "O cliente está bloqueado no ERP.". `acao`, `categoria` and the error codes stay stable codes. `pedido` SHALL be null when the document is not `PEDIDO` or triage is `ERRO`. `contrato` SHALL carry the contract proposal when the document is `CONTRATO` and triage is not `ERRO`, and SHALL be null otherwise.

The portal SHALL create an `ExecucaoAgente` linked to every recorded triage, including file and provider failures, with steps, tools called, result or error, duration, the model that completed the last call, the number of model calls, the input and output tokens summed over every call, and the estimated cost in microdollars. Calls that answered outside the schema and fallback calls count toward calls, tokens, and cost. Input tokens include cache writes and cache reads. The cost SHALL be the sum of each call priced at the checked price of the model that answered it, cache tokens included. When any call used a model without a checked price, the cost SHALL be null and the portal SHALL log a warning with the document id only, without failing the triage. A rejected upload records zero calls, null model and tokens, and null cost. Execution records written before IA-05, with tool calls holding only a name and a result count and without model, calls, or tokens, SHALL remain readable, and their call count SHALL be null. A successful purchase order extraction SHALL record the model-proposed items as `resultado.itensPropostos`. A successful contract extraction SHALL record the model's proposal as `resultado.contratoProposto`. Execution records with either field absent or null SHALL remain valid. The contract SHALL document the five triage operations, the complete result, the standard 403, and the coded 404, 409, 422, and 503 responses before runtime delivery.

#### Scenario: Frontend reads the published contract

- **WHEN** a consumer reads the generated OpenAPI document after the contract release
- **THEN** it specifies multipart upload, result, PDF download, customer selection, and discard, the result shape with nullable `pedido` and `contrato`, the standard 403 Problem Details, and the coded variants for missing or hidden 404, file-not-stored 404, 409, 422, and 503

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

#### Scenario: Order lookup steps read in Portuguese

- **WHEN** purchase order extraction looks up products, customer status, credit, and overdue receivables
- **THEN** each `LOOK_UP_ORDER_DATA` step describes its lookup and result in Brazilian Portuguese, such as "A busca de produtos encontrou 1 produto." and "A consulta de títulos vencidos encontrou 2 títulos vencidos."
- **AND** if an order lookup cannot be completed for a well-formed argument, the step describes the failure in Brazilian Portuguese. The tool error returned to the model can use English.
- **AND** a call with invalid arguments runs no lookup and records no lookup step

#### Scenario: Document is not a purchase order or triage is in error

- **WHEN** the document is classified as `CONTRATO` or `OUTRO`, or triage is recorded as `ERRO`
- **THEN** the triage result has `pedido: null`

#### Scenario: Execution predates IA-03

- **WHEN** the portal validates an existing execution record without `resultado.itensPropostos`, or with that field set to null
- **THEN** the record remains valid

#### Scenario: Document is not a contract or triage is in error

- **WHEN** the document is classified as `PEDIDO` or `OUTRO`, or triage is recorded as `ERRO`
- **THEN** the triage result has `contrato: null`

#### Scenario: Execution predates IA-04

- **WHEN** the portal validates an existing execution record without `resultado.contratoProposto`, or with that field set to null
- **THEN** the record remains valid

#### Scenario: Execution records model, calls, tokens, and cost

- **WHEN** a triage completes after several model calls that report input, output, cache write, and cache read tokens
- **THEN** the linked execution holds the model of the last completed call, the number of calls, the summed input and output tokens, and the summed cost in microdollars, written together with the document

#### Scenario: Model without a checked price

- **WHEN** a triage uses a model that has no checked price
- **THEN** the triage result is unchanged, the execution records a null cost with its calls and tokens, and a warning identifies only the document id

#### Scenario: Execution recorded before IA-05

- **WHEN** a triage recorded before IA-05 has tool calls with only `nome` and `totalResultados` and no model, calls, or tokens
- **THEN** reading, selecting a customer for, and discarding that triage work as before

#### Scenario: Triage fails before model execution

- **WHEN** the portal records a rejected upload
- **THEN** the linked execution holds the failure and duration with no model tools called, zero model calls, and a null model, tokens, and cost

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

### Requirement: Purchase order extraction and review

During `PEDIDO` extraction, the agent SHALL use read-only product, customer status, credit, and overdue receivables lookups. `buscar_produto` SHALL accept a code or part of a description in `termo` and return at most 10 matches with `codigo`, `descricao`, `unidade`, `ativo`, and `precoTabelaCentavos`. `situacao_do_cliente`, `consultar_credito`, and `consultar_titulos_vencidos` SHALL accept a customer code matching `C\d{4}`. An exact product code match SHALL come first within the 10-result limit. The two financial tools SHALL require portfolio access for the uploader under RN-08. A `GERENTE` SHALL have access to both tools for any customer. These four tools SHALL be part of the single list of allowed tools and SHALL be offered only to `PEDIDO` extraction; classification SHALL offer only the two customer searches, `CONTRATO` extraction SHALL offer them and the contract number lookup, and an order tool requested in either SHALL be refused and recorded without running. Arguments outside a tool's schema SHALL spend the single new attempt of the model request. A well-formed customer code that is unknown, or inaccessible to a financial tool, SHALL return an error result without spending that attempt. Each call that runs SHALL be recorded with its arguments and the returned codes. The extraction instructions SHALL ask for the product searches of all printed lines in the same reply, within the limit of five rounds. The agent SHALL report one item for each printed line, even when a product repeats. Each extracted item SHALL include the line as printed in `trecho_no_documento` (not blank) and `preco_unitario_no_documento_centavos` as a nonnegative integer or `null`.

The portal SHALL calculate `pedido` from the extracted proposal and current catalog and customer data for the upload, triage read, and customer selection responses. `pedido` SHALL contain `itens`, `alertas`, `totalErpCentavos`, `limiteDisponivelCentavos`, and `temItemNoCatalogo`. Each item SHALL contain `posicao`, `trechos`, `produto`, `quantidade`, `unidadeNoDocumento`, `precoNoDocumentoCentavos`, `situacao`, and `conversaoRolos`. A matched `produto` SHALL expose `id`, `codigoErp`, `descricao`, `unidade`, `ativo`, and `precoTabelaCentavos`. Without a catalog match, `produto` SHALL be `null`.

The application SHALL determine `situacao` from the catalog and document lines. It SHALL recognize equivalent units after normalizing case, accents, periods, and the unit synonyms `UN/UND/UNID/UNIDADE/UNIDADES/PC/PÇ/PECA/PECAS`, `M/MT/MTS/METRO(S)`, `RL/ROLO/ROLOS`, and `CX/CAIXA/CAIXAS`. A single active match with a compatible unit and a whole quantity from 1 to 9999 SHALL be `CONFERIDO`. Repeated matches SHALL form one item with all source lines. If their units match the product unit and the individual and summed quantities are whole and from 1 to 9999, the item SHALL carry the summed quantity in `CONFIRMAR_SOMA`. A unit mismatch SHALL give `REVISAR_UNIDADE` and a null quantity. An active matched item SHALL also require `REVISAR_UNIDADE` with a null quantity when any line or the group sum has a fractional quantity or exceeds 9999 (RN-06). It contributes zero to the ERP total and retains any applicable roll suggestion. A missing match SHALL give `SEM_CORRESPONDENCIA` and a null quantity. An inactive match SHALL give `SEM_CORRESPONDENCIA` with the inactive product details. `temItemNoCatalogo` SHALL be `false` when no item matches a product in the catalog.

Response validation SHALL enforce, per item (RN-06, US-019): at least one line in `trechos`, and at least two for `CONFIRMAR_SOMA`; a `quantidade` that is a whole number from 1 to 9999 or null; a product and a quantity for `CONFERIDO` and `CONFIRMAR_SOMA`, with an active product; a null quantity for `REVISAR_UNIDADE` and `SEM_CORRESPONDENCIA`; and a product for `REVISAR_UNIDADE`.

#### Scenario: Order with all items checked

- **WHEN** a purchase order has distinct lines for active products with matching units and whole extracted quantities
- **THEN** `pedido` returns each line as `CONFERIDO` with its source line, catalog product and table price, extracted quantity, document unit, and any printed price
- **AND** `temItemNoCatalogo` is `true` and `totalErpCentavos` is the sum of quantities multiplied by their ERP table prices

#### Scenario: Order-only lookup returns a bounded catalog result

- **WHEN** the agent searches during purchase order extraction for a code or part of a description with at least 10 matching products
- **THEN** the lookup returns at most 10 products with the code, description, unit, active flag, and ERP table price for each
- **AND** the four order lookup tools are available only during `PEDIDO` extraction

#### Scenario: Order tools are offered only to purchase order extraction

- **WHEN** the portal sends the classification, contract extraction, and purchase order extraction requests
- **THEN** classification offers only `buscar_cliente_por_cnpj` and `buscar_cliente_por_nome`
- **AND** contract extraction offers those two and `consultar_contratos`
- **AND** purchase order extraction offers those two and `buscar_produto`, `situacao_do_cliente`, `consultar_credito`, and `consultar_titulos_vencidos`, and these seven are the whole list of allowed tools

#### Scenario: Order tool requested outside purchase order extraction

- **WHEN** the model asks for one of the four order tools during classification or contract extraction
- **THEN** nothing runs, the model receives an error result, the execution records the call as refused with a `REFUSE_TOOL` step, and the request continues without spending its new attempt

#### Scenario: Invalid order tool arguments spend the new attempt

- **WHEN** purchase order extraction calls an order tool with arguments outside its schema, such as a blank `termo` or the customer code `C99`
- **THEN** nothing runs, the model receives a tool error with the validation error, and the execution records a `RETRY_INVALID_RESPONSE` step
- **AND** a valid reply completes the extraction

#### Scenario: Invalid order tool arguments twice

- **WHEN** purchase order extraction calls an order tool with invalid arguments and then replies outside the schema again
- **THEN** the upload records `ERRO` with null `tipo`, `motivo`, and `pedido`

#### Scenario: Unknown or inaccessible customer keeps the new attempt

- **WHEN** purchase order extraction calls a financial tool with a well-formed code of a customer that does not exist or is outside the uploading salesperson's portfolio
- **THEN** the tool returns an error result, the step says in Portuguese that the lookup could not be completed, and the call is recorded with its arguments and no code
- **AND** an answer outside the schema afterwards still gets its single new attempt

#### Scenario: Product searches of all lines in one round

- **WHEN** a purchase order has nine lines and the model asks for the nine `buscar_produto` calls in the same reply
- **THEN** the extraction completes within the five rounds, and each call is recorded with its term and the returned product codes
- **AND** the extraction instructions ask for the searches of all lines in the same reply

#### Scenario: Exact product code takes priority

- **WHEN** the agent searches for a product code that also occurs in the descriptions of at least 10 other products
- **THEN** the exact code match is first and the tool returns at most 10 distinct products in total

#### Scenario: Financial tools use the uploader's portfolio

- **WHEN** extraction invokes `consultar_credito` or `consultar_titulos_vencidos` for a customer outside the uploading salesperson's portfolio
- **THEN** each tool returns a `tool_result` with `is_error: true` and the result contains no customer financial data
- **AND** neither call spends the new attempt of the request
- **AND** for an upload by a `GERENTE`, both tools return the requested financial data for the same customer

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

#### Scenario: Spelled-out and plural units match the catalog

- **WHEN** an active catalog product is requested in `UNIDADE`, `UNIDADES`, or `PECAS` for `UN`, in `ROLOS` for `RL`, or in `CAIXAS` for `CX`
- **THEN** a single line with a whole quantity from 1 to 9999 is `CONFERIDO` and retains the original document unit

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

#### Scenario: An oversized line or sum needs review

- **WHEN** a matching line requests 10000 units or matching lines for the same active product have a whole sum above 9999
- **THEN** the item is `REVISAR_UNIDADE` with `quantidade: null` and contributes zero to `totalErpCentavos`
- **AND** the review retains the product and all its source lines on upload and on a later read

#### Scenario: No item matches the catalog

- **WHEN** the purchase order has no line that links to a catalog product
- **THEN** the extracted lines remain available for review, `temItemNoCatalogo` is `false`, and `totalErpCentavos` is zero

#### Scenario: Invalid item is refused by the contract

- **WHEN** the portal would return a `CONFERIDO` item without a product, a quantity of 0 or 2.5, a `CONFIRMAR_SOMA` item with one line, or an item to review with a presumed quantity
- **THEN** response validation rejects the result
