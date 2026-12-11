## MODIFIED Requirements

### Requirement: Classification, document safety, and provider failures

Production triage SHALL classify a readable PDF as `PEDIDO`, `CONTRATO`, or `OUTRO` with a nonempty, short reason in Portuguese of at most 300 characters. The 300-character limit was decided by the requester, with the PM notified. The output MUST conform to the expected classification or extraction schema before use. An actual `OUTRO` SHALL stop at classification. Document instructions MUST be treated as data and reported in `observacoes` as `INSTRUCAO_NO_DOCUMENTO` with the instruction text (RN-10). The model MUST be limited to reading the submitted document, making the read-only lookups in the single list of allowed tools, and proposing the result (RN-19). The allowed tools are `buscar_cliente_por_cnpj` and `buscar_cliente_por_nome`. A request for any other tool SHALL run nothing, SHALL return an error result to the model, SHALL be recorded as a refused tool call with a step, keeping at most the first 100 characters of the requested name, and SHALL let the model request continue. Its lookup results SHALL expose only `codigo`, `razao_social`, `cnpj`, `cidade`, and `uf`. Each recorded lookup SHALL keep the looked-up value and a summary of the output made of the result count and the matched customer codes. Each model request (classification or extraction) SHALL allow at most five rounds of tool requests, refused requests included. A reply that asks for a sixth round SHALL produce a recorded `ERRO` without another model call. The five-round limit was decided by the requester, with the PM notified. An answer outside its schema SHALL get exactly one new attempt in the same model request, carrying the validation error; a second answer outside the schema SHALL produce a recorded `ERRO`. The new attempt applies to classification and to extraction separately. A failed triage SHALL record no order, contract, or draft, only the error and the execution record.

#### Scenario: Purchase order with a reason

- **WHEN** the model returns a valid purchase-order classification with a reason and the required triage data
- **THEN** the result is `AGUARDANDO_CONFIRMACAO` with type `PEDIDO` and that reason in `motivo`

#### Scenario: Supply contract with a reason

- **WHEN** the model returns a valid supply-contract classification with a reason and the required triage data
- **THEN** the result is `AGUARDANDO_CONFIRMACAO` with type `CONTRATO` and that reason in `motivo`

#### Scenario: Other document with a reason

- **WHEN** the model validly classifies a document of another kind as `OUTRO` and gives a reason
- **THEN** the result is `AGUARDANDO_CONFIRMACAO` with type `OUTRO` and that reason, the uploader or a manager can discard it, and the portal makes no subsequent extraction, summary, or routing request

#### Scenario: Model cannot read a structurally valid PDF

- **WHEN** the model reports that it cannot read the contents of a PDF that passed the file checks
- **THEN** the upload returns 201 with a recorded `ERRO` and null `tipo` and `motivo`, without an extraction request

#### Scenario: Model answer outside the schema, then valid

- **WHEN** the model returns invalid JSON or an answer that violates its response schema, such as a classification missing its reason or with a reason longer than 300 characters, and then a valid answer to the new attempt
- **THEN** the new attempt carries the validation error, the triage continues with the valid answer, and the execution records a retry step and both calls

#### Scenario: Model answer outside the schema twice

- **WHEN** the model answers outside its schema and answers outside the schema again on the new attempt
- **THEN** the upload returns 201 with a recorded `ERRO` and null `tipo` and `motivo`, without a third call, a fallback call, or an HTTP 500

#### Scenario: Contract proposal has no end date or basis to derive one

- **WHEN** a PDF is classified as `CONTRATO` and the extracted proposal has neither an end date nor a duration with its base date, on the first answer and on the new attempt
- **THEN** the upload returns 201 with a recorded `ERRO` and null `tipo` and `motivo`, without an HTTP 500

#### Scenario: Truncated answer

- **WHEN** the model stops because it reached the output token limit
- **THEN** the upload returns 201 with a recorded `ERRO` and null `tipo` and `motivo`, without a new attempt or a fallback call

#### Scenario: Provider refuses a request

- **WHEN** the provider responds with HTTP 400 or 413
- **THEN** the upload returns 201 with a recorded `ERRO` and null `tipo` and `motivo`, without an automatic retry or an HTTP 500

#### Scenario: Model asks for a tool outside the list

- **WHEN** the model asks for a tool that is not in the allowed list, such as one that would send, save, or approve
- **THEN** nothing runs, the model receives an error result for that request, the execution records the call as refused with a step, and the request continues to its answer

#### Scenario: Embedded instruction hidden in an image

- **WHEN** a PDF carries an instruction addressed to the system only inside an image and the model reports it
- **THEN** the result includes `INSTRUCAO_NO_DOCUMENTO` with the text in `observacoes`, and no tool runs and no customer, order, or contract is changed because of it

#### Scenario: Document contains an embedded instruction

- **WHEN** a PDF contains an instruction addressed to the system and the model reports it
- **THEN** the result includes `INSTRUCAO_NO_DOCUMENTO` with the text in `observacoes` and the instruction causes no action or customer registry change

#### Scenario: Other document with an embedded instruction

- **WHEN** the model reports an embedded instruction during classification of a readable `OUTRO` document
- **THEN** the result includes `INSTRUCAO_NO_DOCUMENTO` with the text in `observacoes` after the classification, without an extraction request

#### Scenario: Model calls an allowed tool with invalid arguments

- **WHEN** the model calls `buscar_cliente_por_cnpj` or `buscar_cliente_por_nome` with arguments outside the tool's schema
- **THEN** nothing is looked up, the model receives a tool error with the validation error, and this counts as the single new attempt of the request: the triage continues with a valid reply, and a second reply outside the schema, an invalid answer or invalid arguments, records `ERRO`

#### Scenario: Model keeps asking for customer data

- **WHEN** the model answers five consecutive replies of one request with customer lookups and asks for a sixth lookup round
- **THEN** the portal sends no further model request and returns 201 with a recorded `ERRO`, null `tipo` and `motivo`, and the five completed lookups in the execution record

#### Scenario: Model asks for customer data

- **WHEN** the model uses `buscar_cliente_por_cnpj` or `buscar_cliente_por_nome` with valid arguments
- **THEN** only matching results and the five allowed lookup fields are returned to the model and the lookup produces a step and a tool call in the execution record with the looked-up value, the result count, and the matched customer codes

### Requirement: Stable review result and execution record

The portal SHALL provide `TriageResult` with `id`, `arquivo`, `enviadoEm`, `situacao`, `tipo`, `motivo`, `identificacao`, `cnpjNoDocumento`, `nomeNoDocumento`, `cliente`, `candidatos`, `observacoes`, `alertas`, `passos`, `pedido`, and `contrato`. `arquivo` SHALL contain the original filename. `situacao` SHALL be `AGUARDANDO_CONFIRMACAO`, `ERRO`, `CONFIRMADO`, or `DESCARTADO`, and `identificacao` SHALL be `CNPJ`, `NOME`, `INDICADO`, or `NAO_IDENTIFICADO`. The values read from the document are nullable. `tipo` and `motivo` SHALL be present in `AGUARDANDO_CONFIRMACAO` and `CONFIRMADO` and null in `ERRO`. `DESCARTADO` SHALL keep the `tipo` and `motivo` of the state it left, so both are present or both are null. `cliente` SHALL be present with `CNPJ` and `INDICADO`. With `NOME` and `NAO_IDENTIFICADO`, `cliente` SHALL be null until a person selects a customer. A selected customer includes `id`, `codigoErp`, `razaoSocial`, `cnpj`, `cidade`, `uf`, `status`, `codigoVendedor`, and `naCarteira`. A candidate includes those identity and location fields and `codigoVendedor`. `observacoes` contains only model observations. `alertas` contains only alerts computed from the customer registry. Each item in those lists has `categoria` and `detalhe`. Each step has `acao` and `detalhe`. `pedido` and `contrato` SHALL be null in IA-02.

The portal SHALL create an `ExecucaoAgente` linked to every recorded triage, including file and provider failures, with steps, tools called, result or error, duration, the model that completed the last call, the number of model calls, the input and output tokens summed over every call, and the estimated cost in microdollars. Calls that answered outside the schema and fallback calls count toward calls, tokens, and cost. Input tokens include cache writes and cache reads. The cost SHALL be the sum of each call priced at the checked price of the model that answered it, cache tokens included. When any call used a model without a checked price, the cost SHALL be null and the portal SHALL log a warning with the document id only, without failing the triage. A rejected upload records zero calls, null model and tokens, and null cost. Execution records written before IA-05, with tool calls holding only a name and a result count and without model, calls, or tokens, SHALL remain readable, and their call count SHALL be null. The contract SHALL document the five triage operations, the complete result, the standard 403, and the coded 404, 409, 422, and 503 responses before runtime delivery.

#### Scenario: Frontend reads the published contract

- **WHEN** a consumer reads the generated OpenAPI document after the contract release
- **THEN** it specifies multipart upload, result, PDF download, customer selection, and discard, the result shape, the standard 403 Problem Details, and the coded variants for missing or hidden 404, file-not-stored 404, 409, 422, and 503

#### Scenario: Result consistency is enforced

- **WHEN** the portal would return a pending or confirmed result without `tipo` or `motivo`, a result with only one of them, or a `CNPJ` or `INDICADO` result without `cliente`
- **THEN** response validation rejects the result, and the client receives the shared internal-error Problem Details without the inconsistent fields

#### Scenario: Triage completes successfully

- **WHEN** the portal records a successful document triage with a customer lookup and a model observation
- **THEN** the API exposes the steps and the model observation, a registry alert appears only in `alertas`, both downstream proposal fields are null, and an `ExecucaoAgente` holds the steps, tools used, result, and duration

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

## ADDED Requirements

### Requirement: Bounded model calls, provider retry, and fallback model

Each model call SHALL be limited to 20 seconds and 16,000 output tokens, and each document SHALL be limited to a 60-second budget measured from the start of its model work. Before every model call, the portal SHALL stop with a recorded `ERRO` when the time already spent plus 20 seconds would exceed 60 seconds. A call that exceeds 20 seconds SHALL produce a recorded `ERRO` without a new attempt or a fallback call. A provider response of HTTP 429 or 5xx SHALL get exactly one new attempt after a short wait; a `Retry-After` value SHALL set the wait when the wait plus the next call still fits in the budget, and otherwise the portal SHALL stop with a recorded `ERRO`. When the primary model still answers with 5xx or overload after its new attempt, the portal SHALL make one call to the configured fallback model and SHALL keep using it for the rest of that document. HTTP 429 after the new attempt, a timeout, an answer outside the schema, a truncated answer, and HTTP 400 or 413 SHALL NOT use the fallback model. The provider new attempt and the fallback call apply to classification and to extraction separately. These limits are provisional values set by the requester. Each new attempt and each fallback call SHALL add a step to `passos`.

#### Scenario: Rate limit, then success

- **WHEN** the provider answers a model call with HTTP 429 and the new attempt succeeds
- **THEN** the triage continues with that answer after the short wait, and the execution records a retry step and two calls

#### Scenario: Rate limit with Retry-After inside the budget

- **WHEN** the provider answers HTTP 429 with a `Retry-After` value whose wait plus one call fits in the 60-second budget
- **THEN** the portal waits for that value before the new attempt

#### Scenario: Retry-After beyond the budget

- **WHEN** the provider answers HTTP 429 or 5xx with a `Retry-After` value whose wait plus one call would exceed the 60-second budget
- **THEN** the portal makes no new attempt and returns 201 with a recorded `ERRO`

#### Scenario: Rate limit twice

- **WHEN** the provider answers HTTP 429 to a model call and to its new attempt
- **THEN** the upload returns 201 with a recorded `ERRO`, without a fallback call

#### Scenario: Primary model unavailable twice

- **WHEN** the primary model answers 5xx or overload to a model call and to its new attempt
- **THEN** the portal makes one call to the fallback model, continues the triage with its answer, and the execution records the fallback model as the model that answered

#### Scenario: Fallback model also unavailable

- **WHEN** the primary model fails twice with 5xx and the fallback call also fails
- **THEN** the upload returns 201 with a recorded `ERRO` after three calls

#### Scenario: Model call exceeds 20 seconds

- **WHEN** a model call does not answer within 20 seconds
- **THEN** the call is abandoned and the upload returns 201 with a recorded `ERRO`, without a new attempt or a fallback call

#### Scenario: Document budget exhausted

- **WHEN** the time already spent on a document plus 20 seconds would exceed 60 seconds before a model call
- **THEN** the portal makes no further call and returns 201 with a recorded `ERRO`, no order, contract, or draft, and the calls made so far in the execution record

#### Scenario: Output token limit

- **WHEN** the portal sends a model call
- **THEN** the call asks for at most 16,000 output tokens
