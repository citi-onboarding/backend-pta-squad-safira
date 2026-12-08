## Why

Salespeople currently open and interpret each incoming PDF by hand. IA-02 gives the uploader a document type with a reason, a customer match or candidates, and a record of the triage steps so the portal can support human review and the downstream order and contract workflows.

## What Changes

- Accept one PDF per upload and report unreadable documents as `ERRO`, including files that exceed the size or page limit. Make stored PDFs available to authorized viewers.
- Classify the PDF as a purchase order, supply contract, or other document. Give a reason for the classification and allow only read-only customer lookups against the portal's ERP mirror.
- Identify the customer by CNPJ or compatible upload context, suggest candidates by name, and allow an authorized person to select a customer or discard the triage.
- Record every triage attempt as an `ExecucaoAgente`, including its result or failure. Keep document observations and customer registry alerts distinct in the API.
- Publish the Zod-backed OpenAPI contract first for FRONT-08 and IA-03. Deliver the route implementation in a second pull request based on the contract branch.

### Scope

- **Included:** upload, result, PDF download, customer selection, and discard. Includes classification and its reason, customer identification, permissions, disk storage, and a record of the agent's steps.
- **Deferred:** order drafting, order alert calibration, and prompt examples (IA-03), proposed contracts and payment term normalization (IA-04), automatic retry, per-call time and token limits, estimated cost, and expanded injection and invalid-tool cases (IA-05), summaries and routing of other documents (E06), and the triage screen (FRONT-08).

## Capabilities

### New Capabilities

- `document-triage`: production intake, classification, customer identification, human review, and execution history. Reuses the capability path from the active IA-01 evaluation change. There is no consolidated spec for this capability in `openspec/specs/` yet.

### Modified Capabilities

None in the consolidated specs. The design records the production rules that differ from IA-01 and the startup rule to reconcile when the deltas are consolidated.

## Impact

- **Business:** delivers US-018 and the execution record from US-023 and unblocks IA-03, IA-04, IA-05, FRONT-08, and E06. PRD section 8 provides the end-to-end latency target. Measurement with live Claude requires a live run with the model key the PM supplies.
- **API:** adds five operations under `/triagem`. The exact client-visible error shape and unresolved cases are recorded in the design for resolution before publication.
- **Database:** uses existing `Documento`, `ExecucaoAgente`, and `Cliente` models. A schema migration is unnecessary for this change.
- **Security:** applies session, role, and document access rules. Document contents are untrusted data under RN-10. The model sees only the current PDF and applicable read-only lookup results. The server credential is supplied externally. Application logs exclude document content, lookup data, and credentials.
- **Operations:** requires a writable upload directory and a persistent volume where documents must survive container replacement. The runtime uses `multer` and `unpdf`, and the Anthropic SDK is already a production dependency.
- **Observability:** stores triage steps, tool calls, result or error, and duration in the execution record. IA-05 owns cost tracking.
- **Documentation:** update ADR 0004 and the IA-01 change summary for the SDK dependency, record delivery evidence in the IA-02 change summary, and hand off the finalized contract to downstream tasks.
