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

The portal SHALL read the model's contract number without leading or trailing whitespace, in the proposal and in every registry check. The model's notice period SHALL be an integer from 0 through 3650 days, the same limit as saving a contract, and its term in months, when present, an integer from 1 through 120. An answer outside these limits SHALL be handled like any answer outside the schema: one new attempt, then `ERRO`.

#### Scenario: Contract number with surrounding spaces

- **WHEN** the model reports `numero: " CT-001 "` and a contract `CT-001` is registered
- **THEN** `contrato.numero` is `CT-001` and `contrato.alertas` includes `CONTRATO_JA_CADASTRADO`

#### Scenario: Notice period or term above its limit

- **WHEN** the model reports a notice period above 3650 days or a term above 120 months
- **THEN** the portal asks for the answer once more; a valid second answer gives `AGUARDANDO_CONFIRMACAO`, and a second answer outside the limits records `ERRO`, and both the upload and every later read return the recorded triage without an HTTP 500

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

The portal SHALL create an `ExecucaoAgente` linked to every recorded triage, including file and provider failures, with steps, tools called, result or error, and duration. Estimated cost remains nullable. A successful purchase order extraction SHALL record the model-proposed items as `resultado.itensPropostos`. A successful contract extraction SHALL record the model's proposal as `resultado.contratoProposto`. Execution records with either field absent or null SHALL remain valid. The contract SHALL document the five triage operations, the complete result, the standard 403, and the coded 404, 409, 422, and 503 responses before runtime delivery.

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

#### Scenario: Document is not a purchase order or triage is in error

- **WHEN** the document is classified as `CONTRATO` or `OUTRO`, or triage is recorded as `ERRO`
- **THEN** the triage result has `pedido: null`

#### Scenario: Document is not a contract or triage is in error

- **WHEN** the document is classified as `PEDIDO` or `OUTRO`, or triage is recorded as `ERRO`
- **THEN** the triage result has `contrato: null`

#### Scenario: Execution predates IA-04

- **WHEN** the portal validates an existing execution record without `resultado.contratoProposto`, or with that field set to null
- **THEN** the record remains valid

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
