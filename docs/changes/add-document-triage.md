---
change_id: add-document-triage
date: 2026-12-08
status: in-progress
owners: [Luana Allatta Guerra]
tags: [triage, ai-agent, documents, uploads, ia-02]
related_adrs: [ADR-0004, ADR-0009]
openspec_change: openspec/changes/add-document-triage/
---

# Document triage (IA-02)

## Objective

Salespeople open and interpret each PDF a customer sends by hand. IA-02 lets a
salesperson or manager upload a PDF and receive its type with a reason, the
customer it belongs to (or candidates), and the steps the agent took, with each
run recorded in `ExecucaoAgente`.

## Change made

- **Contract (PR #58):** `TriageResult`, the classification schema with a
  reason, the upload and selection schemas, coded Problem Details, and the five
  `/triagem` operations in `triage.openapi.ts` and `openapi.json`. After the
  peer and PM reviews, `TriageResult` has three state branches: pending and
  confirmed results always carry `tipo` and `motivo`, `ERRO` carries neither,
  and `DESCARTADO` keeps the values of the state it left. `CNPJ` and `INDICADO`
  always include `cliente`, and `motivo` has at most 300 characters.
- **Module `src/modules/triage`:** `triage.router.ts` (HTTP, multipart with
  `multer` in memory, request and response validation), `triage.service.ts`
  (file checks, agent loop, identification, review actions),
  `triage.repository.ts` (Prisma), `document-storage.ts` (PDF on disk),
  `customer-identification.ts` (CNPJ, indication, and name candidates), and
  `triage-request.ts` (production request builders with the two read-only
  tools and the new rule 1). `create-app.ts` mounts the router at `/triagem`.
- **Agent:** `messages.create` through an injected `TriageModelClient`, with
  every reply validated by Zod. The classification turn returns `legivel`,
  `tipo`, `motivo`, and `observacoes`. Orders and contracts get an extraction
  turn with the IA-01 proposal schemas. The model may call only
  `buscar_cliente_por_cnpj` and `buscar_cliente_por_nome`, which return
  `codigo`, `razao_social`, `cnpj`, `cidade`, and `uf`.
- **Configuration:** `UPLOADS_DIR` (default `./data/uploads`), `TRIAGE_MODEL`
  (`claude-haiku-5-5`), and `TRIAGE_FALLBACK_MODEL` (`claude-sonnet-5-5`) in
  `env.ts`. An empty `ANTHROPIC_API_KEY` counts as absent. Compose passes the
  key, the models, and the upload directory to the API and mounts a named
  volume. The Dockerfile creates `/app/data/uploads` owned by `node`.
- **Dependencies:** `multer@2.5.0` and `@types/multer@2.3.0` (new); `unpdf@1.9.1`
  moved to `dependencies`. `@anthropic-ai/sdk` was already a runtime dependency.
- **Documentation:** a dated correction in ADR 0004 and an update to the IA-01
  change summary about the SDK dependency. ADR 0009 records disk storage.

## Resulting behavior

- `POST /triagem` with a readable PDF of up to 5,242,880 bytes and three pages
  returns 201 with `AGUARDANDO_CONFIRMACAO`, the type, and the reason, and
  records the document and its `ExecucaoAgente` in one write.
- A `clienteId` sent before an oversized file is still validated: an invalid
  UUID returns 400 and an absent customer returns 422, without recording a
  triage.
- A CNPJ that matches one customer identifies it as `CNPJ` and stores its ID.
  Without a CNPJ, name matching by normalized words returns up to five
  candidates with `NOME` and a null `cliente`.
- A `clienteId` that the document does not contradict yields `INDICADO`. A
  CNPJ of another registered customer takes precedence and adds
  `NOME_DIFERENTE_DO_CADASTRO`. A blocked or inactive customer adds
  `CLIENTE_BLOQUEADO` or `CLIENTE_INATIVO`.
- `OUTRO` stops at classification with its reason, in `AGUARDANDO_CONFIRMACAO`.
- A file over the byte limit, content without `%PDF-`, a PDF that `unpdf`
  cannot open, or a PDF over three pages returns 201 with `ERRO` and null
  `tipo` and `motivo`, without a model call. Every PDF that opens and fits the
  byte limit is kept as `<documentoId>.pdf`, including one over three pages;
  oversized, non-PDF, and corrupt files are not. Downloading a file that was
  not kept returns 404 `ARQUIVO_NAO_GUARDADO`.
- Invalid JSON, a reply outside its schema (including a reason over 300
  characters), a truncated reply, or provider HTTP 400 or 413 records `ERRO`
  and never returns 500.
- Each model request allows five rounds of customer lookups. A reply that
  asks for a sixth becomes `ERRO` without another call.
- An instruction inside the document becomes the observation
  `INSTRUCAO_NO_DOCUMENTO` with its text, and nothing in it is followed.
- `GET /triagem/:id` and `GET /triagem/:id/arquivo` are open to the uploader
  and managers. Anyone else, an unknown ID, and a document in `ENVIADO` or
  `EM_TRIAGEM` receive 404 `TRIAGEM_NAO_ENCONTRADA`.
- `PUT /triagem/:id/cliente` works only in `AGUARDANDO_CONFIRMACAO`, keeps the
  original `identificacao` (also when a person replaces a `CNPJ` or
  `INDICADO` match), and adds the `SELECT_CUSTOMER` step that marks the
  person's choice.
  `POST /triagem/:id/descartar` works in `AGUARDANDO_CONFIRMACAO` or `ERRO`.
  Final documents return 409 `DOCUMENTO_JA_CONFIRMADO` or
  `DOCUMENTO_JA_DESCARTADO`. Selection in `ERRO` returns 409
  `DOCUMENTO_EM_ERRO`, and an absent customer returns 422
  `CLIENTE_NAO_ENCONTRADO`.
- `FINANCEIRO` and `ADMINISTRADOR` receive the standard 403. Without a key,
  `POST /triagem` returns 503 `IA_INDISPONIVEL`.
- `naCarteira` is computed for the viewer: true for managers and for the
  salesperson who owns the customer's portfolio.

## Impact

- **API:** five new operations under `/triagem`. No existing path or component
  changed in `openapi.json`.
- **Database:** no migration. Uses the existing `Documento`,
  `ExecucaoAgente`, and `Cliente` models. An unread document is stored with
  `tipo = OUTRO` and exposed with `tipo: null`.
- **Operations:** the API needs a writable, durable `UPLOADS_DIR`. Compose
  provides a named volume; the Railway volume still needs confirmation
  (ADR 0009). Without `ANTHROPIC_API_KEY`, the API starts and uploads return 503.
- **Security:** document contents are data (RN-10); the model has only
  read-only lookups (RN-19); logs carry only `documentoId` and never bodies,
  PDFs, customer data, or the key.
- **Downstream:** unblocks IA-03, IA-04, IA-05, FRONT-08, and E06.

## Validations executed

Run on Windows with Node.js 22 and Docker 29.9.3, on the implementation branch
after merging the reviewed contract.

| Command                                          | Result                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`                              | Exit 0.                                                                                                                                                                                                                                                                                                                                                     |
| `pnpm verify`                                    | First run: typecheck, lint, 1,409 unit tests in 82 files, and 3 architecture tests passed; `openspec validate --all --strict` failed because task 8.4 sat under group 9. After moving it, 25 of 25 OpenSpec items passed. The final run is recorded in task 9.1.                                                                                            |
| `pnpm test:coverage`                             | 1,409 tests passed; 99.07% statements, 95.55% branches, 99% functions, 99.67% lines in the configured scope.                                                                                                                                                                                                                                                |
| `pnpm build`                                     | Exit 0.                                                                                                                                                                                                                                                                                                                                                     |
| `pnpm test:integration`                          | 171 tests in 14 files passed in 431.63 s, including the triage suite and the `ENVIADO` and `EM_TRIAGEM` cases.                                                                                                                                                                                                                                              |
| `pnpm test:container`                            | First run exited with code 13: a WSL process also listens on port 3001, and the first health request to `127.0.0.1:3001` hung before the API was ready, so the script's cleanup did not run. The container itself reported `healthy`. After removing the leftover smoke containers and network, the rerun printed `Production container smoke test passed.` |
| `openspec validate add-document-triage --strict` | Valid.                                                                                                                                                                                                                                                                                                                                                      |

After the local code review fixes (task 8.6): `pnpm format:check` exit 0;
`pnpm verify` passed with 1,417 unit tests, 3 architecture tests, and 25 of
25 OpenSpec items; `pnpm test:coverage` passed with the same coverage figures;
`pnpm build` exit 0; and `pnpm test:integration
src/modules/triage/triage.integration.test.ts` passed 16 tests. The full
integration suite and the container smoke test were not rerun, because the
fixes change only triage routing and service code, not other modules, the
database schema, or delivery.

Live Claude classification and end-to-end latency were not measured; every
model reply in tests and in the local acceptance run came from an injected fake
client.

## Related artifacts

- Proposal: [proposal.md](../../openspec/changes/add-document-triage/proposal.md)
- Specification: [spec.md](../../openspec/changes/add-document-triage/specs/document-triage/spec.md)
- Design: [design.md](../../openspec/changes/add-document-triage/design.md)
- Tasks: [tasks.md](../../openspec/changes/add-document-triage/tasks.md)
- ADRs: [ADR 0004](../adr/0004-document-reading-approach-for-triage.md) and
  [ADR 0009](../adr/0009-persist-triage-pdfs-on-a-mounted-volume.md)

## Usage

1. Set `ANTHROPIC_API_KEY` in the server environment (never in a committed
   file). Optionally set `TRIAGE_MODEL`, `TRIAGE_FALLBACK_MODEL`, and
   `UPLOADS_DIR`.
2. Sign in as a salesperson or manager and send `multipart/form-data` to
   `POST /triagem` with `arquivo` and an optional `clienteId`.
3. Reopen with `GET /triagem/:id`; fetch the PDF from `GET /triagem/:id/arquivo`
   and show it as a `blob:` URL (Helmet blocks cross-origin frames).

## Implementation notes

- `TRIAGE_FALLBACK_MODEL` is provisioned but not used yet; retry and fallback
  belong to IA-05, as do per-call time and token limits and cost
  (`custoEstimadoMicrodolares` stays null).
- The PM delegated the provisional choices to the requester on condition that
  she is notified. The 300-character reason, the five lookup rounds, the
  name-matching rule, and keeping non-PDF content off disk are requester
  decisions. The requester also decided the 5 MiB and three-page limits (ADR 0004)
  and disk storage on a mounted volume (ADR 0009). Only the model key for the
  live verification comes from the PM (see the design).
- Live classification quality and end-to-end latency with the real Claude API
  were not measured; tests and the local acceptance run used an injected fake
  client.
- Multer 2.5.0 with Busboy 1.6.0 accepts a file of exactly `fileSize` bytes,
  so the limit is the cap itself. A text field sent after an oversized file
  cannot be read and follows the recorded `ERRO` path; Supertest always sends
  fields first, so that order has no automated test.
- Left to their owner tasks: `is_error` tool results and the per-call timeout
  (IA-05), and catalog-related alerts in the extraction prompt (IA-03).
- The filesystem write and the database write cannot share a transaction. When
  the database outcome is ambiguous, the PDF is kept and a warning with only
  the `documentoId` is logged.
