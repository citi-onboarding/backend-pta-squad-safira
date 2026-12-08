## Context

See [proposal.md](proposal.md) for scope and [spec.md](specs/document-triage/spec.md) for observable behavior. ADR 0004 was accepted on 2026-12-03 after the Claude run. The spike provider already uses `messages.create`. The SDK is already in `dependencies`, while `unpdf` is a development dependency. `Documento` requires an original filename and a document type. `ExecucaoAgente` already has JSON columns for the execution record.

## Goals / Non-Goals

**Goals:** Publish a usable contract ahead of the runtime. Keep file access, model decisions, and user actions independently testable. Preserve the spike as an evaluation tool and use the current dashboard as the pattern for module composition.

**Non-Goals:** ERP writes, autonomous approvals, a new extraction pipeline, and a new database migration. See the proposal for the scope owned by downstream tasks.

## Decisions

### Contract and module boundaries

Register the Zod schemas and five paths in `triage.openapi.ts`, import the registration from both OpenAPI scripts, and generate `openapi.json`. Follow the dashboard's contract-first pattern. Adding the router to the first PR would couple frontend contract review to runtime delivery. Use the shared `requireRole` middleware's standard 403 Problem Details response without `codigo`. Use `codigo` for triage-specific 404, 409, 422, and 503 responses.

In the second PR, compose the router, service, Prisma repository, file storage, and model client in `create-app.ts`. Inject the model, repository, and storage through interfaces. The router handles HTTP and validates the request and response. The service orchestrates file checks, classification, identification, and user actions. The repository handles database operations. Query a narrow projection of the portal's synchronized `Cliente` records. Importing another module would violate module isolation. Calling the ERP directly for this lookup would change the data source named by IA-02.

Check document access before checking whether its file is stored. Unknown and unauthorized IDs receive the same document-level 404. An authorized viewer who receives `ARQUIVO_NAO_GUARDADO` can still open the triage result, and FRONT-08 hides the PDF viewer.

### PDF validation and storage

Read one multipart upload into memory with a `multer` file size limit. The 5 MiB limit is inclusive at 5,242,880 bytes. Multer places the file in `req.file`, not in the body. The router validates `{ ...req.body, arquivo: req.file?.buffer }` with `triageUploadSchema`, so the runtime and `openapi.json` share the same schema. Check the byte count before parsing, require `%PDF-` at byte zero, and use `unpdf` to open the PDF and count pages. The upload's filename and browser media type are metadata. Only a readable PDF within both limits reaches Claude, as ADR 0004 specifies. Text extraction would lose the images and layout on which some of the spike samples depend.

Retain an openable PDF within the byte limit when it has more than three pages, so a person can review it. Record an unread result for any file that fails size, format, or page checks. Oversized files and PDFs that fail to open remain off disk. **Requester decision, PM notified:** also keep content without a PDF header off disk. The task explicitly requires discarding oversized bytes and leaves retention of non-PDF content open. Report the missing file through the existing `ARQUIVO_NAO_GUARDADO` download contract after access is checked.

`document-storage.ts` classifies the file for triage and writes or reads the original bytes by document ID. It reports whether the file is readable, oversized, invalid, or over the page limit. The service will use that result to decide whether to call the model. Route tests cover the recorded `ERRO` and download response once the router is wired.

Use the existing exact `unpdf@1.9.1` pin in production so the API can count PDF pages with the spike's parser. Use `multer@2.5.0` for multipart uploads. The stable October 22, 2026 release includes the October security fix. Use `@types/multer@2.3.0` as a development dependency for the middleware's TypeScript declarations. Its September 28, 2026 release is tagged for TypeScript 5.9, the project's compiler version. Record build-script prompts for review before approval.

Store retained PDFs under `UPLOADS_DIR` as `<documentoId>.pdf`. Keep the original filename in `Documento.arquivo` and constrain reads to the generated document path. Provision `./data/uploads` by default and ignore that directory in git. The runtime image uses `/app` as its working directory and creates `/app/data/uploads` with `node` ownership before the user switch. Compose sets the API's `UPLOADS_DIR` to that absolute path and mounts the `triage-uploads` named volume there. Serve an authorized PDF inline and keep the existing Helmet setup. FRONT-08 fetches the file and displays a blob URL. The requester decided on disk storage, with the PM notified (ADR 0009). An object store is an alternative if the hosting topology requires sharing files across instances.

### Model interaction and customer decisions

Use direct Messages API calls behind a small injectable interface. Read the final response from its content blocks and validate the data with Zod before using it. The spike's `messages.parse` refinement failure explains the need to handle malformed or invalid output as a triage failure. An agent framework adds a layer to a flow that has a small, fixed set of tools and explicit transitions. Handle provider 400 and 413 as unreadable-document outcomes. IA-05 owns retries and model-call budgets.

**Requester decision, PM notified:** Use the existing IA-01 order and contract proposal schemas for production extraction. The task explicitly requires a contract with neither an end date nor the information needed to derive it to produce `ERRO`. A schema limited to the extracted identity fields would accept that response.

**Requester decision, PM notified:** Give the production classification response a separate unreadable outcome indicated by `legivel: false`. Use `legivel: true` for a classification with type and reason. Collect observations in the classification response so a readable `OUTRO` can report `INSTRUCAO_NO_DOCUMENTO` in the same turn. The spike uses `outro` for both cases. Inferring readability from the model's reason would make application behavior depend on free text. This distinction is internal to the model exchange.

Keep the PDF in a user document block and list only the two permitted customer tools in the production instructions (RN-10, RN-19). Each tool returns `codigo`, `razao_social`, `cnpj`, `cidade`, and `uf`. Use validation at the tool boundary. The app derives identification and registry alerts from trusted customer data. Compare names by normalized words in code. A database similarity extension would introduce a migration and change the matching rule requested by the task. Compute `naCarteira` from the current viewer, using the shared portfolio rule where applicable. Persisting a viewer-specific flag would make a subsequent read return the wrong answer for another viewer.

### Customer identification decisions

**Requester decision, PM notified:** An exact registered CNPJ takes precedence, including when it agrees with the upload indication. Compare the complete CNPJ against the registry after removing formatting punctuation. Without an exact match, use `INDICADO` only when the uploaded customer's registry data agrees with the document evidence. A different CNPJ contradicts the indication even when absent from the registry. When the document has a name and no CNPJ, use the same word comparison as for name candidates. Incompatible indications fall through to name candidates. A readable `OUTRO` can retain the upload indication from the ficha without an extraction request.

**Requester decision, PM notified:** Require all normalized document-name words to appear in the registered company name. Prefer an exact normalized full name, then order by `codigoErp` and take five. Matching any single word could admit unrelated companies through common terms. Keep `cliente` null for one or more name candidates and use `NOME`. Use `NAO_IDENTIFICADO` for zero candidates. Preserve the original `identificacao` on manual selection and append a step for the human choice when the route is wired. Emit status alerts for the customer actually associated with the triage, including a customer indicated at upload.

**Requester decision, PM notified:** When the document's conflicting CNPJ is unregistered, keep its original spelling in `cnpjNoDocumento` and compute name candidates from the same registry as usual. The indicated customer can still qualify by name for human selection. Requiring a manual search in every such case would hide useful candidates.

### Record and state consistency

Keep the API's nullable type compatible with the database's required type. Persist an unread document as `OUTRO` and expose a null type when the document could not be read. Distinguish that fallback from a successful classification of an actual other document. Store the completed result and execution together in a database transaction. Use conditional updates where required to keep state changes consistent when writes race. Design file-write failure handling explicitly because the filesystem and the database have separate commit boundaries. Keep request bodies, PDF contents, and customer details out of application logs. Give the uploader access to the execution trail through the result under the document access rule.

**Requester decision, PM notified:** Reject complete multipart requests with a missing, repeated, unexpected, or invalid field with 400 before recording triage. For a valid request structure with a file over the byte limit, prioritize the required unread record when Multer stops parsing at the file boundary. Use the filename from the size error and keep `cliente` null. Multer can stop before a trailing `clienteId`, so this outcome does not require a field order. Use the first disallowed byte as Multer's cutoff because its parser emits the size-limit event at equality.

**Requester decision, PM notified:** Record a storage-write failure or an unavailable provider as `ERRO` with a safe failure reason when the database can record the attempt. Preserve any completed steps and tool calls. If the database write fails, return the shared internal-error response. Remove a retained PDF only when Prisma reports a definite rejection, such as a foreign-key violation, and a fresh lookup confirms that the document ID is absent. A connection failure, an unclassified write error, or an unavailable verification is ambiguous. Retain the PDF for reconciliation and log a warning whose only identifying field is `documentoId`. A response for an unrecorded triage cannot expose a result ID.

### Runtime setup and IA-01 compatibility

Set `TRIAGE_MODEL` to `claude-haiku-5-5` and `TRIAGE_FALLBACK_MODEL` to `claude-sonnet-5-5` by default. Pass the environment variables through Compose and treat an exactly empty `ANTHROPIC_API_KEY` as absent. Keep the key placeholder commented in `.env.example`. The startup scenario intentionally supersedes the active IA-01 specification's empty-key scenario for the shared server environment. Coordinate that replacement before consolidating either delta so the startup outcome has a single definition.

The task asks to add `motivo` to `classificacaoSchema`. The IA-02 production contract instead requires `motivo` in `classificacaoComMotivoSchema`, which extends the type-only schema. The spike runner and providers continue to use `classificacaoSchema`. The runner validates the reply before scoring its type against the answer key. Making `motivo` mandatory on the original schema would reject existing type-only responses and fixtures and require changes to the evaluation workflow. Record this compatibility decision in the contract PR.

## Risks / Trade-offs

- A named Compose volume only covers Compose deployments. The current base also deploys to Railway, where a volume is mounted at the configured upload path. Verify on the first deployment that the `node` user can write that path before claiming redeployment persistence. The choice of a shared store for multiple replicas is outside this change.
- The model can fail to report a document instruction or to classify correctly. Use generated PDFs and the fake model to verify the application path. Live Claude classification quality and end-to-end latency require a live run with the model key the PM supplies.
- Uploads contain customer data. Keep client PDFs and spreadsheets outside the repository and use generated test inputs. Review the stored result and steps for data minimization under RN-10 and RN-14.
- Disk capacity, contents, and access depend on deployment. A failure to store a PDF needs a controlled error and consistent file and database state.

## Migration Plan

Publish the contract PR against `develop`, then publish the implementation PR against the contract branch. Before rollout, provision the upload volume and runtime environment and verify that the `node` user can write the directory. The application can start without the model credential, in which case uploads report `IA_INDISPONIVEL`. Rollback is an application rollback. Retain the database records and uploaded files for recovery.

Review the ADR decision in consolidation. Update ADR 0004 and the IA-01 change summary to state that the SDK is already a runtime dependency. Record the local-storage decision and its deployment implications in the appropriate ADR under the repository's ADR rules.

## Contract decisions

The requester approved the Green implementation of these choices. The requester confirmed them on 2026-12-08, with the PM notified.

### Unreadable document message

A recorded failure returns `situacao: "ERRO"`, `tipo: null`, and `motivo: null`, including failures after classification. FRONT-08 displays `Não foi possível ler este arquivo` from `situacao` on upload and on reopening, following the frontend-owned presentation pattern referenced by the requester for BACK-11. `TriageResult` keeps its original fields and `motivo` remains reserved for classification.

### Mutation states and HTTP errors

Permit customer selection only in `AGUARDANDO_CONFIRMACAO` and discard in `AGUARDANDO_CONFIRMACAO` or `ERRO`. For an authorized request blocked by a confirmed or discarded document, expose HTTP 409 with `DOCUMENTO_JA_CONFIRMADO` or `DOCUMENTO_JA_DESCARTADO`, respectively. Keep the confirmed-document code aligned with the IA-04 handoff in the [BACK-11 design](../add-contract-deadlines/design.md).

- Return `409 DOCUMENTO_EM_ERRO` when an authorized user tries to select a customer while the triage is in `ERRO`. The current state conflicts with the operation. The failure to read the PDF is already recorded in the triage result.
- Use `422 CLIENTE_NAO_ENCONTRADO` when a well-formed `clienteId` references an absent customer in either `POST /triagem` or `PUT /triagem/:id/cliente`. On upload, validate the supplied reference before recording triage or calling the model. A malformed UUID is a 400 validation error. The upload may omit `clienteId`. BACK-11 uses the same 422 for a well-formed reference to an absent customer.
- Use `404 TRIAGEM_NAO_ENCONTRADA` for both a missing triage and a triage the caller cannot access. Apply uploader-or-manager access to both mutations. Allow selection of an existing customer outside a salesperson's portfolio. Triage records the document's customer, and `naCarteira` lets IA-03 and FRONT-08 apply the order-draft restriction. Both mutations return 200 with the updated result so the client can refresh its view from the response.
- Return 400 for malformed path IDs or invalid request bodies. Document the multipart upload with required `arquivo` and optional `clienteId`. File rejection after a valid submission follows the recorded `ERRO` contract.

### Review feedback on the contract PR

Safira and Gabriel requested these changes in the reviews of PR #58. The requester confirmed each choice on 2026-12-08, with the PM notified.

- **Result consistency.** `TriageResult` has three branches. `AGUARDANDO_CONFIRMACAO` and `CONFIRMADO` require `tipo` and `motivo`. `ERRO` has both null. `DESCARTADO` keeps the values of the state it left, so both are present or both are null. A refinement also requires `cliente` for `CNPJ` and `INDICADO`, because the task defines both as identifications of a matched customer. Response validation therefore catches an inconsistent result before FRONT-08 or IA-03 receive it. Leaving the fields nullable in every state was rejected: clients would need to handle a pending triage without a classification.
- **States outside the result.** `SituacaoDocumento` also has `ENVIADO` (the database default) and `EM_TRIAGEM`. The portal creates the document and its `ExecucaoAgente` in one write, already in `AGUARDANDO_CONFIRMACAO` or `ERRO`, so triage never leaves a document in an intermediate state. Any other state is treated as missing and returns `404 TRIAGEM_NAO_ENCONTRADA`, so a document left by another flow never becomes a 500. Adding intermediate states to `TriageResult` was rejected: it would change the enum that FRONT-08 copies for a state that IA-02 never produces.
- **Identification after manual selection.** `identificacao` keeps its original value and describes the automatic identification. The selection adds a `SELECT_CUSTOMER` step to `passos`, which is how clients know a person chose the customer, including when the person replaces a `CNPJ` or `INDICADO` match. The task lets the person choose among the candidates "ou busca outro", so selection is not limited to `NOME` and `NAO_IDENTIFICADO`. A new value such as `SELECIONADO` was rejected because the task fixes four identifications and FRONT-08 and IA-03 copy that enum. Registry alerts computed at triage stay because they describe the document; status alerts follow the selected customer.
- **Reason length.** The task asks for "uma frase em português" and sets no number. `motivo` accepts at most 300 characters in the classification schema and the result. The SDK moves `maxLength` into the JSON Schema description of the request, so the provider still receives a supported schema. A longer model answer fails Zod validation and becomes the recorded `ERRO`.
- **`OUTRO` state.** A readable `OUTRO` is `AGUARDANDO_CONFIRMACAO` with its reason. The task stops it at classification, and the person can discard it. E06 owns its summary and routing.
- **Feature reference.** The task header names F18 and its body names "F08 — Triagem de documentos com agente". Following the PM's review, the PR uses F08.

### Local code review fixes

A local review with `/citi-code-review` and `/code-review` before the peer review found these points. The requester confirmed each choice on 2026-12-08, with the PM notified.

- **Lookup round limit.** The tool loop had no limit, so a document instruction (RN-10) or a hesitant model could keep a request open and resend the PDF on every turn. Each model request now allows five lookup rounds. A reply that asks for a sixth becomes `INVALID_MODEL_RESPONSE` without another call. The task gives IA-05 the per-call time, tokens, retries, and refusal of tools outside the list, but no task owned this loop. Five rounds cover one CNPJ and a few name variations. Leaving the loop to IA-05 was rejected because the first production model call would ship without a bound on untrusted input.
- **Fields before an oversized file.** Multer parses fields in order. A `clienteId` sent before an oversized file is already in the body when the size error arrives, so the router validates it: an invalid UUID returns 400 and an absent customer returns 422, both without recording a triage. A field after the file cannot be read and keeps the recorded `ERRO`.
- **Incomplete CNPJ.** Only a complete 14-digit CNPJ can contradict an indicated customer. Partial OCR text or a CNPJ format that `completeCnpj` cannot read falls back to the name comparison. Supporting the alphanumeric CNPJ is a shared change outside IA-02.
- **Execution validated before the write.** The service validates the execution record with `triageExecutionSchema` before `documento.create`. An invalid record therefore fails before anything is written, and the request's PDF is removed. A read-back failure is no longer reported as an ambiguous write.
- **Left to their owner tasks.** Returning `is_error` tool results for invalid lookups belongs to IA-05 ("recusa de ferramenta fora da lista"), as does the per-call timeout. Catalog-related alerts in the extraction prompt belong to IA-03 (alert calibration). Pre-filtering name candidates in SQL would compare with accents and change the task's matching rule, so names stay filtered in code.

### Requester decisions

The PM delegated these provisional choices to the requester on condition that the PM is notified. The requester confirmed them on 2026-12-08 and the PM was notified in the pull requests. The requester also decided the items first left to the PM, with the PM notified: retained PDFs stay on disk under `UPLOADS_DIR` on a durable volume (the Compose `triage-uploads` volume, and a Railway volume mounted at the same path; ADR 0009), and the 5 MiB and three-page limits stay as ADR 0004 set them. The PM's only remaining part is the model key: the requester runs the live verification once the PM configures the key in the deployment environment.

## Pending Decisions

Resolve any remaining acceptance decision before the Red phase that exercises it.

| Question                             | Options                                                                                                                                                               | Provisional recommendation                                                                                                                                                                                       |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Model fallback and live verification | Enable automatic model switching or provision the setting for a later policy. Run live acceptance once the PM configures the model key in the deployment environment. | Provision configuration and reserve retry and fallback policy for IA-05. The PM supplies the model key; the requester runs the live verification. Keep all test and local acceptance wiring on an injected fake. |
| Hosting storage                      | Use a durable mounted directory on Railway or adopt a separate storage provider if the deployment requires it.                                                        | Decided by the requester, PM notified: a durable volume mounted at `UPLOADS_DIR` (ADR 0009). Compose and the writable runtime directory remain in the implementation scope.                                      |
| Feature reference                    | The task header names F18, and its body names F08.                                                                                                                    | Resolved by the PM review of PR #58: use F08.                                                                                                                                                                    |
