## Why

Salespeople re-enter purchase orders received as PDFs. IA-03 lets them review extracted lines against the catalog and the customer's credit position, then open a draft linked to the source document.

## What Changes

- Expose a purchase order proposal with source lines, catalog matches, quantities, ERP prices, and items that need review. Include a whole-roll conversion when the catalog configuration supports it.
- Calculate the ERP total and registry alerts from current data. Refresh customer and credit alerts when a person selects a different customer.
- Accept optional `documentoId` in `POST /pedidos`. Confirming a document opens a new draft, records the source in its history, and confirms the document in the same transaction. Manual draft opening remains available without a document.
- Publish the OpenAPI contract for FRONT-08 in the first PR. Deliver the behavior in a second PR stacked on the contract PR.

### Scope

- **Included:** Read-only tools for purchase order extraction, item review, deterministic alerts, and document-linked draft creation. Confirmed items are set through the existing `PUT /pedidos/:id/itens` flow.
- **Deferred:** The review screen (FRONT-08), displaying both prices side by side (E08), retries and cost (IA-05), and blocking submission for an expired contract (S3T15).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `document-triage`: extends the active IA-02 delta with the purchase order proposal and calculation of catalog, credit, and contract alerts.
- `order-assembly`: extends the active BACK-06 delta with document-linked draft creation and confirmation. The delta updates the existing draft-opening requirement.

## Impact

- **Business:** Implements document-to-draft review in US-019 and unblocks FRONT-08 and E08.
- **API:** Populates `TriageResult.pedido` for purchase order triage. Extends `POST /pedidos` with optional `documentoId` and coded 409 and 422 Problem Details for document confirmation.
- **Database:** Uses the existing `Pedido.documentoId`, document confirmation fields, and execution JSON. No migration is required.
- **Security:** Preserves portfolio checks and requires document ownership or the `GERENTE` role to confirm. The agent uses read-only tools under ADR 0004. A person confirms each draft before the usual order workflow.
- **Observability:** Uses the triage execution record for proposed items and tool calls, and order history for the source document. Application logs exclude document content and customer data.
- **Documentation:** Publishes the generated API contract, records the rollout and verification in the change summary, and hands off the roll conversion and review fields to FRONT-08.
