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

Read one multipart upload into memory with a `multer` file size limit. Multer places the file in `req.file`, not in the body. The router validates `{ ...req.body, arquivo: req.file?.buffer }` with `triageUploadSchema`, so the runtime and `openapi.json` share the same schema. Use `unpdf` to count pages and send the PDF itself to Claude, as ADR 0004 specifies. Text extraction would lose the images and layout on which some of the spike samples depend.

Use the existing exact `unpdf@1.9.1` pin and move it to production dependencies. Select an exact `multer` release in Phase 3 and record the release date and rationale. Record build-script prompts for review before approval.

Store retained PDFs under `UPLOADS_DIR` as `<documentoId>.pdf`. Keep the original filename in `Documento.arquivo` and constrain reads to the generated document path. Provision `./data/uploads` by default, ignore that directory in git, and create it with `node` ownership in the runtime image before the user switch. Compose mounts a named volume for the API upload directory. Serve an authorized PDF inline and keep the existing Helmet setup. FRONT-08 fetches the file and displays a blob URL. The requester decided on disk storage, with the PM notified (ADR 0009). An object store is an alternative if the hosting topology requires sharing files across instances.

### Model interaction and customer decisions

Use direct Messages API calls behind a small injectable interface. Read the final response from its content blocks and validate the data with Zod before using it. The spike's `messages.parse` refinement failure explains the need to handle malformed or invalid output as a triage failure. An agent framework adds a layer to a flow that has a small, fixed set of tools and explicit transitions. Handle provider 400 and 413 as unreadable-document outcomes. IA-05 owns retries and model-call budgets.

Keep the PDF in a user document block and list only the two permitted customer tools in the production instructions (RN-10, RN-19). Each tool returns `codigo`, `razao_social`, `cnpj`, `cidade`, and `uf`. Use validation at the tool boundary. The app derives identification and registry alerts from trusted customer data. Compare names by normalized words in code. A database similarity extension would introduce a migration and change the matching rule requested by the task. Compute `naCarteira` from the current viewer, using the shared portfolio rule where applicable. Persisting a viewer-specific flag would make a subsequent read return the wrong answer for another viewer.

### Record and state consistency

Keep the API's nullable type compatible with the database's required type. Persist an unread document as `OUTRO` and expose a null type when the document could not be read. Distinguish that fallback from a successful classification of an actual other document. Store the completed result and execution together in a database transaction. Use conditional updates where required to keep state changes consistent when writes race. Design file-write failure handling explicitly because the filesystem and the database have separate commit boundaries. Keep request bodies, PDF contents, and customer details out of application logs. Give the uploader access to the execution trail through the result under the document access rule.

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

### Requester decisions

The PM delegated these provisional choices to the requester on condition that the PM is notified. The requester confirmed them on 2026-12-08 and the PM was notified in the pull requests. The requester also decided the items first left to the PM, with the PM notified: retained PDFs stay on disk under `UPLOADS_DIR` on a durable volume (the Compose `triage-uploads` volume, and a Railway volume mounted at the same path; ADR 0009), and the 5 MiB and three-page limits stay as ADR 0004 set them. The PM's only remaining part is the model key: the requester runs the live verification once the PM configures the key in the deployment environment.

## Pending Decisions

Resolve any remaining acceptance decision before the Red phase that exercises it.

| Question                                        | Options                                                                                                                                                                  | Provisional recommendation                                                                                                                                                                                                                                                                                                                              |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identification priority and meaning             | Choose CNPJ or upload context when both agree. Use name fallback or stop on an unmatched CNPJ. Preserve the original identification or change it after manual selection. | Prefer an exact registered CNPJ, use `INDICADO` for compatible upload context without a stronger match, and offer name candidates when usable. Confirm zero-candidate and manual-selection semantics, inactive or missing indicated customers, the unregistered conflicting CNPJ case, and the name ranking and tie-break for the five-candidate limit. |
| Model response scope and unreadable `OUTRO`     | Reuse full IA-01 proposal schemas or validate only IA-02 fields. Treat any `outro` as valid or distinguish unreadable content explicitly.                                | Confirm whether the existing contract-end refinement is required for IA-02. Prefer only the extracted fields consumed by IA-02 if the refinement is deferred. Decide how a classification that stops at `OUTRO` can still report `INSTRUCAO_NO_DOCUMENTO`, and how an unreadable PDF differs from a valid `OUTRO`.                                      |
| Invalid file retention and multipart boundaries | Keep all capped uploads or keep valid PDFs only. Use decimal MB or binary MiB. Map malformed multipart to validation failure or an unread record.                        | Recommend retaining a valid four-page PDF for review and keeping non-PDF or corrupt content off disk. Confirm download behavior for each case, the exact byte boundary, and responses for missing files, additional parts, or invalid customer fields.                                                                                                  |
| Model fallback and live verification            | Enable automatic model switching or provision the setting for a later policy. Run live acceptance once the PM configures the model key in the deployment environment.    | Provision configuration and reserve retry and fallback policy for IA-05. The PM supplies the model key; the requester runs the live verification. Keep all test and local acceptance wiring on an injected fake.                                                                                                                                        |
| Hosting storage                                 | Use a durable mounted directory on Railway or adopt a separate storage provider if the deployment requires it.                                                           | Decided by the requester, PM notified: a durable volume mounted at `UPLOADS_DIR` (ADR 0009). Compose and the writable runtime directory remain in the implementation scope.                                                                                                                                                                             |
| Feature reference                               | The task header names F18, and its body names F08.                                                                                                                       | Resolved by the PM review of PR #58: use F08.                                                                                                                                                                                                                                                                                                           |
