## Purpose

Accept an incoming document, classify it, identify its customer, and expose the stored result and execution trail for authorized human review.

## ADDED Requirements

### Requirement: Triage service availability

The portal SHALL start when the server-side Anthropic key is absent or exactly empty. The default primary and fallback model IDs SHALL be `claude-haiku-5-5` and `claude-sonnet-5-5`, configurable independently through `TRIAGE_MODEL` and `TRIAGE_FALLBACK_MODEL`. The upload directory SHALL be configurable through `UPLOADS_DIR` and default to `./data/uploads`. An authenticated and authorized upload without a configured key SHALL receive `503 IA_INDISPONIVEL`. The service MUST keep the key out of logs and client responses.

#### Scenario: Model settings absent

- **WHEN** the portal starts without a model key or overrides for the model IDs or the upload directory
- **THEN** startup succeeds and both model settings and the upload directory have their respective defaults

#### Scenario: Triage settings overridden

- **WHEN** the portal starts with a custom primary model ID, fallback model ID, or upload directory
- **THEN** startup succeeds, the triage configuration uses the supplied settings, and omitted settings keep their defaults

#### Scenario: Empty key from deployment environment

- **WHEN** the portal starts with the key set to an empty string
- **THEN** startup succeeds and the model is treated as unavailable

#### Scenario: Upload without a configured provider

- **WHEN** an authenticated salesperson or manager uploads a PDF without a configured key
- **THEN** the response is a 503 Problem Details with `codigo` equal to `IA_INDISPONIVEL` and the model receives no request

### Requirement: Authorized document intake and access

The portal SHALL accept one multipart `arquivo` and an optional UUID `clienteId` at `POST /triagem`, returning 201 with `TriageResult` for a recorded triage. Triage SHALL require a valid session and role `VENDEDOR` or `GERENTE`. `GET /triagem/:id` and `GET /triagem/:id/arquivo` SHALL grant access to the uploader and managers. Forbidden role and missing or hidden document responses SHALL use Problem Details. The missing or hidden document response SHALL include `codigo`. The portal SHALL record a triage document together with its execution, already in `AGUARDANDO_CONFIRMACAO` or `ERRO`. A document in any state outside `TriageResult`, such as `ENVIADO` or `EM_TRIAGEM`, SHALL be treated as missing.

#### Scenario: Upload from a customer's profile

- **WHEN** an authenticated salesperson submits a PDF and the customer's UUID as multipart fields
- **THEN** the response is 201 with the triage result and the portal considers the supplied customer in identification

#### Scenario: Multipart fields are invalid

- **WHEN** an authorized upload has a missing required file part, a repeated or unexpected field, or an invalid customer UUID
- **THEN** the API returns 400 Problem Details without creating a triage or calling the model

#### Scenario: Read a triage result after upload

- **WHEN** the uploader or a manager opens an existing triage by its ID
- **THEN** the response is 200 with the stored triage result as seen by that viewer

#### Scenario: Read a retained file

- **WHEN** the uploader or a manager requests the retained file for an existing triage
- **THEN** the response is 200 with the PDF bytes, `Content-Type: application/pdf`, and an inline content disposition

#### Scenario: Document is missing or belongs to another salesperson

- **WHEN** a salesperson requests a result or file for an unknown ID or for another salesperson's triage
- **THEN** the response is a 404 Problem Details with `codigo` equal to `TRIAGEM_NAO_ENCONTRADA` for both outcomes

#### Scenario: Document outside the review states

- **WHEN** an authorized user requests the result, the file, customer selection, or discard for a document whose state is `ENVIADO` or `EM_TRIAGEM`
- **THEN** the response is a 404 Problem Details with `codigo` equal to `TRIAGEM_NAO_ENCONTRADA` and no update occurs

#### Scenario: Forbidden role

- **WHEN** an authenticated `FINANCEIRO` or `ADMINISTRADOR` calls any of the five triage operations
- **THEN** the response is a 403 Problem Details without `codigo`

#### Scenario: Missing session

- **WHEN** a person calls a triage operation without a valid session
- **THEN** the response is 401

### Requirement: File limits and unread records

The portal SHALL accept PDFs of up to 5,242,880 bytes (5 MiB) and three pages for reading by the model. The file MUST start with `%PDF-` and open as a PDF. The original filename and browser media type MUST NOT determine whether the content is a PDF. A file above either limit, content without the PDF header, or a PDF that cannot be opened SHALL produce a recorded `ERRO` result before any model call. An `ERRO` result SHALL have null `tipo` and `motivo`, including when retrieval follows a model error after classification. FRONT-08 SHALL show `Não foi possível ler este arquivo` based on `situacao`. The stored document type for an unread result SHALL be `OUTRO`. The original filename SHALL be available in the result. Files above the byte limit and content that cannot be opened as a PDF MUST remain off disk. A valid PDF within the byte limit SHALL remain available for review when it exceeds the page limit.

#### Scenario: Valid one-page PDF

- **WHEN** an authorized user uploads a one-page PDF within the byte limit
- **THEN** the portal stores the PDF, makes its original bytes available, and submits it for classification

#### Scenario: PDF on the page limit

- **WHEN** an authorized user uploads a readable three-page PDF below the size limit
- **THEN** the portal sends the original PDF to the configured model for classification

#### Scenario: PDF on the byte limit

- **WHEN** an authorized user uploads a readable PDF of exactly 5,242,880 bytes and at most three pages
- **THEN** the portal stores the original bytes and submits the PDF for classification

#### Scenario: File exceeds the size limit

- **WHEN** an authorized user uploads a file above 5,242,880 bytes
- **THEN** the API returns 201 with `ERRO`, null `tipo` and `motivo`, records the failed triage, and makes no call to the model
- **AND** an authorized request for the file returns a 404 Problem Details with `codigo` equal to `ARQUIVO_NAO_GUARDADO`

#### Scenario: Customer field precedes an oversized file

- **WHEN** an upload sends `clienteId` before a file above the size limit
- **THEN** an invalid UUID returns 400 and a well-formed UUID of an absent customer returns 422 `CLIENTE_NAO_ENCONTRADO`, in both cases without recording a triage, and an existing customer yields the recorded 201 `ERRO` with a null `cliente`

#### Scenario: Oversized file precedes the upload customer field

- **WHEN** the supported file field exceeds the size limit before the upload's customer field can be read
- **THEN** the API returns a recorded 201 `ERRO` with the original filename and a null `cliente` and makes no model call

#### Scenario: PDF has four pages

- **WHEN** an authorized user uploads a PDF of four pages within the size limit
- **THEN** the API returns 201 with `ERRO`, null `tipo` and `motivo`, records the failed triage, and makes no call to the model
- **AND** the portal keeps the original PDF available to authorized viewers for manual review

#### Scenario: Uploaded contents are not a PDF

- **WHEN** an authorized user uploads a file within the byte limit without the `%PDF-` header at the start, even if the filename or the browser's media type identifies it as a PDF
- **THEN** the API returns 201 with `ERRO`, null `tipo` and `motivo`, records the failed triage, and makes no call to the model
- **AND** an authorized request for the file returns `404 ARQUIVO_NAO_GUARDADO`

#### Scenario: Corrupt PDF has a PDF header

- **WHEN** an authorized user uploads bytes within the size limit that start with `%PDF-` and cannot be opened as a PDF
- **THEN** the API returns 201 with `ERRO`, null `tipo` and `motivo`, records the failed triage, and makes no call to the model
- **AND** an authorized request for the file returns `404 ARQUIVO_NAO_GUARDADO`

### Requirement: Classification, document safety, and provider failures

Production triage SHALL classify a readable PDF as `PEDIDO`, `CONTRATO`, or `OUTRO` with a nonempty, short reason in Portuguese of at most 300 characters. The 300-character limit was decided by the requester, with the PM notified. The output MUST conform to the expected classification or extraction schema before use. An actual `OUTRO` SHALL stop at classification. Document instructions MUST be treated as data and reported in `observacoes` as `INSTRUCAO_NO_DOCUMENTO` with the instruction text (RN-10). The model MUST be limited to reading the submitted document, making the two read-only customer lookups, and proposing the result (RN-19). Its lookup results SHALL expose only `codigo`, `razao_social`, `cnpj`, `cidade`, and `uf`. Each model request (classification or extraction) SHALL allow at most five rounds of customer lookups. A reply that asks for a sixth round SHALL produce a recorded `ERRO` without another model call. The five-round limit was decided by the requester, with the PM notified.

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

#### Scenario: Model answer outside the schema

- **WHEN** the model returns invalid JSON or an answer that violates its response schema, such as a classification missing its reason or with a reason longer than 300 characters
- **THEN** the upload returns 201 with a recorded `ERRO` and null `tipo` and `motivo`, without an automatic retry or an HTTP 500

#### Scenario: Contract proposal has no end date or basis to derive one

- **WHEN** a PDF is classified as `CONTRATO` and the extracted proposal has neither an end date nor a duration with its base date
- **THEN** the upload returns 201 with a recorded `ERRO` and null `tipo` and `motivo`, without an automatic retry or an HTTP 500

#### Scenario: Provider refuses a request

- **WHEN** the provider responds with HTTP 400 or 413
- **THEN** the upload returns 201 with a recorded `ERRO` and null `tipo` and `motivo`, without an automatic retry or an HTTP 500

#### Scenario: Document contains an embedded instruction

- **WHEN** a PDF contains an instruction addressed to the system and the model reports it
- **THEN** the result includes `INSTRUCAO_NO_DOCUMENTO` with the text in `observacoes` and the instruction causes no action or customer registry change

#### Scenario: Other document with an embedded instruction

- **WHEN** the model reports an embedded instruction during classification of a readable `OUTRO` document
- **THEN** the result includes `INSTRUCAO_NO_DOCUMENTO` with the text in `observacoes` after the classification, without an extraction request

#### Scenario: Model keeps asking for customer data

- **WHEN** the model answers five consecutive replies of one request with customer lookups and asks for a sixth lookup round
- **THEN** the portal sends no further model request and returns 201 with a recorded `ERRO`, null `tipo` and `motivo`, and the five completed lookups in the execution record

#### Scenario: Model asks for customer data

- **WHEN** the model uses `buscar_cliente_por_cnpj` or `buscar_cliente_por_nome` with valid arguments
- **THEN** only matching results and the five allowed lookup fields are returned to the model and the lookup produces a step and a tool call in the execution record

### Requirement: Customer identification and selection

The portal SHALL derive customer identification and status alerts from the synchronized customer registry. A conclusive CNPJ match SHALL identify the customer automatically. An upload context that the document does not contradict SHALL support identification as `INDICADO`. An exact CNPJ pointing to another registered customer SHALL take precedence over the uploaded indication and add `NOME_DIFERENTE_DO_CADASTRO`. Name matching SHALL compare words without differences in case or accents and offer up to five candidates for human selection. The uploader or a manager SHALL be able to select an existing customer with `PUT /triagem/:id/cliente` only in `AGUARDANDO_CONFIRMACAO`, returning 200 with the updated result. A manual selection SHALL keep the original `identificacao` and add a step for the person's choice to `passos`. `identificacao` therefore records how the portal identified the customer automatically. A `SELECT_CUSTOMER` step in `passos` marks a person's choice, including a choice that replaces a `CNPJ` or `INDICADO` match. Registry alerts computed at triage, such as `NOME_DIFERENTE_DO_CADASTRO`, stay in `alertas` because they describe the document. Status alerts follow the currently selected customer. A well-formed reference to an absent customer in an otherwise valid upload or selection SHALL produce `422 CLIENTE_NAO_ENCONTRADO`. An invalid UUID format SHALL produce 400.

The portal SHALL ignore formatting punctuation when comparing the full CNPJ. An exact registered CNPJ takes precedence when it agrees with the upload indication. Without a conclusive CNPJ match, a different CNPJ or, in the absence of a CNPJ, a conflicting documented name SHALL prevent automatic association to the indicated customer. Name matching SHALL require all normalized words in the document name to occur in the registered company name. The candidate list SHALL rank the exact normalized name first, then break ties by `codigoErp`. One or more candidates SHALL produce `NOME` and a null `cliente`. No candidates SHALL produce `NAO_IDENTIFICADO` after automatic matching and upload indication have been evaluated.

#### Scenario: Purchase order with a CNPJ match

- **WHEN** the model reads a purchase order with a CNPJ matching one registered customer and the upload has no customer indication
- **THEN** the result identifies the customer with `CNPJ` and the document stores that customer's ID

#### Scenario: Name yields two candidate customers

- **WHEN** a purchase order has no CNPJ and a name that matches two registered customers by words with different casing or accents
- **THEN** the result reports `NOME` with the two candidates and a null `cliente` until a person chooses

#### Scenario: Indicated customer has the document CNPJ

- **WHEN** the complete CNPJ from the PDF, ignoring formatting punctuation, matches the customer indicated at upload
- **THEN** the portal identifies the customer by `CNPJ` and stores that customer's ID

#### Scenario: Only one registered company contains all document-name words

- **WHEN** exactly one company name contains all the document-name words and the document has no automatic match or compatible indication
- **THEN** the result reports `NOME` with the one candidate and a null `cliente`

#### Scenario: More than five name candidates

- **WHEN** the name of a customer in the document yields more than five possible candidates
- **THEN** the result exposes the first five candidates, giving priority to an exact normalized full name and breaking ties by `codigoErp`, and leaves `cliente` null pending human selection

#### Scenario: Upload context agrees with the document

- **WHEN** an upload includes a customer UUID and a readable document without a CNPJ or other customer evidence that contradicts the indicated customer
- **THEN** the result identifies that customer with `INDICADO` and the document stores the indicated customer's ID

#### Scenario: Document CNPJ conflicts with the indicated customer

- **WHEN** the upload indicates one customer and the document's CNPJ matches a different registered customer
- **THEN** the portal identifies and stores the customer matched by CNPJ and includes `NOME_DIFERENTE_DO_CADASTRO` in `alertas`

#### Scenario: Unregistered document CNPJ contradicts the indicated customer

- **WHEN** the document CNPJ differs from the indicated customer's CNPJ and is absent from the registry
- **THEN** the portal leaves `cliente` null and preserves the original `cnpjNoDocumento`
- **AND** the portal reports `NOME` with up to five name candidates, which may include the indicated customer, or `NAO_IDENTIFICADO` with an empty list when no name candidate matches

#### Scenario: Incomplete CNPJ does not contradict the indicated customer

- **WHEN** an upload indicates a customer and the document's CNPJ text does not form a complete 14-digit CNPJ, and the document name agrees with the indicated customer
- **THEN** the result identifies the indicated customer with `INDICADO` and keeps the CNPJ text as read in `cnpjNoDocumento`

#### Scenario: Document name contradicts the indicated customer without a CNPJ

- **WHEN** a document has no CNPJ and its name includes a word absent from the indicated customer's registered name
- **THEN** the portal leaves `cliente` null and offers registered candidates by the document name when available

#### Scenario: No customer or name candidate can be found

- **WHEN** the document has no conclusive CNPJ match, compatible indication, or registered name candidate
- **THEN** the result reports `NAO_IDENTIFICADO` with a null `cliente` and empty `candidatos`

#### Scenario: Other document was uploaded from a customer profile

- **WHEN** classification returns a readable `OUTRO` for a document uploaded with an existing customer indication
- **THEN** the portal retains that customer as `INDICADO` and makes no extraction request

#### Scenario: Customer is blocked or inactive

- **WHEN** the customer identified for a document has status `BLOQUEADO` or `INATIVO`
- **THEN** the result includes `CLIENTE_BLOQUEADO` or `CLIENTE_INATIVO` respectively in `alertas`, including when the association comes from the upload indication

#### Scenario: Uploader selects a customer

- **WHEN** a salesperson who owns a triage with `NOME` identification and two candidates submits one candidate's UUID to `PUT /triagem/:id/cliente`
- **THEN** the portal persists the selected customer and returns 200 with that customer in `cliente`, `identificacao` still equal to `NOME`, and a new step for the selection in `passos`

#### Scenario: Person replaces an automatic match

- **WHEN** the uploader selects customer B for a pending triage that the portal identified as customer A by `CNPJ`
- **THEN** the result returns customer B in `cliente`, `identificacao` still equal to `CNPJ`, a `SELECT_CUSTOMER` step in `passos`, and status alerts for customer B

#### Scenario: Select a customer outside the salesperson's portfolio

- **WHEN** the uploader selects an existing customer from another portfolio for a triage in `AGUARDANDO_CONFIRMACAO`
- **THEN** the portal stores the selection and returns the customer with `naCarteira` set to false

#### Scenario: Referenced customer is absent on upload

- **WHEN** an otherwise valid upload contains a well-formed `clienteId` for an absent customer
- **THEN** the response is 422 Problem Details with `codigo` equal to `CLIENTE_NAO_ENCONTRADO` and no triage is recorded or sent to the model

#### Scenario: Selected customer is absent

- **WHEN** an authorized user submits the well-formed UUID of an absent customer for a triage in `AGUARDANDO_CONFIRMACAO`
- **THEN** the response is 422 Problem Details with `codigo` equal to `CLIENTE_NAO_ENCONTRADO` and the existing selection is preserved

#### Scenario: Select a customer after a triage read failure

- **WHEN** an otherwise authorized user attempts customer selection for a triage in `ERRO`
- **THEN** the response is 409 Problem Details with `codigo` equal to `DOCUMENTO_EM_ERRO` and the existing selection is preserved

#### Scenario: Portfolio flag depends on the viewer

- **WHEN** a manager and a salesperson view the same accessible triage for a customer outside that salesperson's portfolio
- **THEN** both see the identified customer, with `naCarteira` true for the manager and false for the salesperson

#### Scenario: Salesperson views a customer in their portfolio

- **WHEN** a salesperson views an accessible triage for a customer in their portfolio
- **THEN** `cliente.naCarteira` is true

### Requirement: Discard a triage

The portal SHALL allow the uploader or a manager to discard a triage in `AGUARDANDO_CONFIRMACAO` or `ERRO` with `POST /triagem/:id/descartar`. It SHALL store `DESCARTADO` and return 200 with the updated result when the operation succeeds. An otherwise authorized customer selection or discard of a confirmed or already discarded document SHALL return 409 with `codigo` equal to `DOCUMENTO_JA_CONFIRMADO` or `DOCUMENTO_JA_DESCARTADO`, respectively. A user without access who attempts either mutation SHALL receive `404 TRIAGEM_NAO_ENCONTRADA`.

#### Scenario: Uploader discards a pending triage

- **WHEN** the uploader discards their triage in `AGUARDANDO_CONFIRMACAO`
- **THEN** the update returns 200 with `DESCARTADO`, and a later read reports the same state

#### Scenario: Discard a failed triage

- **WHEN** an uploader or a manager discards a triage in `ERRO`
- **THEN** the response is 200 with `DESCARTADO` and the result keeps the null `tipo` and `motivo`

#### Scenario: Document is already final

- **WHEN** an otherwise authorized user attempts customer selection or discard on a confirmed or already discarded document
- **THEN** the response is 409 Problem Details with `DOCUMENTO_JA_CONFIRMADO` for a confirmed document or `DOCUMENTO_JA_DESCARTADO` for a discarded document, and the document retains its state

#### Scenario: Attempt to change another salesperson's document

- **WHEN** a salesperson attempts customer selection or discard on another salesperson's triage
- **THEN** the response is 404 Problem Details with `TRIAGEM_NAO_ENCONTRADA` and no update occurs

### Requirement: Stable review result and execution record

The portal SHALL provide `TriageResult` with `id`, `arquivo`, `enviadoEm`, `situacao`, `tipo`, `motivo`, `identificacao`, `cnpjNoDocumento`, `nomeNoDocumento`, `cliente`, `candidatos`, `observacoes`, `alertas`, `passos`, `pedido`, and `contrato`. `arquivo` SHALL contain the original filename. `situacao` SHALL be `AGUARDANDO_CONFIRMACAO`, `ERRO`, `CONFIRMADO`, or `DESCARTADO`, and `identificacao` SHALL be `CNPJ`, `NOME`, `INDICADO`, or `NAO_IDENTIFICADO`. The values read from the document are nullable. `tipo` and `motivo` SHALL be present in `AGUARDANDO_CONFIRMACAO` and `CONFIRMADO` and null in `ERRO`. `DESCARTADO` SHALL keep the `tipo` and `motivo` of the state it left, so both are present or both are null. `cliente` SHALL be present with `CNPJ` and `INDICADO`. With `NOME` and `NAO_IDENTIFICADO`, `cliente` SHALL be null until a person selects a customer. A selected customer includes `id`, `codigoErp`, `razaoSocial`, `cnpj`, `cidade`, `uf`, `status`, `codigoVendedor`, and `naCarteira`. A candidate includes those identity and location fields and `codigoVendedor`. `observacoes` contains only model observations. `alertas` contains only alerts computed from the customer registry. Each item in those lists has `categoria` and `detalhe`. Each step has `acao` and `detalhe`. `pedido` and `contrato` SHALL be null in IA-02.

The portal SHALL create an `ExecucaoAgente` linked to every recorded triage, including file and provider failures, with steps, tools called, result or error, and duration. IA-02 SHALL allow a null estimated cost. The contract SHALL document the five triage operations, the complete result, the standard 403, and the coded 404, 409, 422, and 503 responses before runtime delivery.

#### Scenario: Frontend reads the published contract

- **WHEN** a consumer reads the generated OpenAPI document after the contract release
- **THEN** it specifies multipart upload, result, PDF download, customer selection, and discard, the result shape, the standard 403 Problem Details, and the coded variants for missing or hidden 404, file-not-stored 404, 409, 422, and 503

#### Scenario: Result consistency is enforced

- **WHEN** the portal would return a pending or confirmed result without `tipo` or `motivo`, a result with only one of them, or a `CNPJ` or `INDICADO` result without `cliente`
- **THEN** response validation rejects the result, and the client receives the shared internal-error Problem Details without the inconsistent fields

#### Scenario: Triage completes successfully

- **WHEN** the portal records a successful document triage with a customer lookup and a model observation
- **THEN** the API exposes the steps and the model observation, a registry alert appears only in `alertas`, both downstream proposal fields are null, and an `ExecucaoAgente` holds the steps, tools used, result, and duration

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
