## Why

DATA-03 cleans legacy spreadsheets. DATA-04 links the cleaned order items and receivables to the ERP and loads the history needed by the dashboard and churn analysis, with a traceable outcome for every source row.

## What Changes

- Add an operator command that reads the original spreadsheet files and reuses DATA-03 cleaning before matching and loading.
- Resolve customer and product references against ERP data. Prefer an existing ERP receivable over the spreadsheet copy.
- Persist matched history in transactions using the existing unique keys. Record a history-load run with balanced counts and row-level explanations.
- Keep source rows in the database report. Terminal output contains aggregate counts.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `historical-data-load`: Add ERP matching, idempotent persistence, and history-load reporting.

## Impact

- The command lives in `scripts/data`. It uses the shared database entry point and the existing Prisma models. This change adds no HTTP endpoint.
- The report uses `RegistroSincronizacao.relatorio`. The command reuses existing database identifiers and does not introduce a pending-row table.
- DATA-05 and FRONT-14 consume this delivery.

## Scope

- In scope: match customer references by normalized code, CNPJ, or exact normalized name when unique; match products by ERP code; check quantities; and load accepted order items and receivables.
- A matched row in the lookup-only customer sheet is reported as discarded with the reason "cliente já existe no ERP". A divergent order item is checked by order number and product against the ERP and becomes pending if the corresponding item cannot be found.
- Out of scope: editing ERP customer or product master data, report retrieval over HTTP, the FRONT-14 report screen, and the DATA-05 churn dataset.
- The load adds no migration or API contract change. Raw source rows stay in the database report, and the command prints aggregate counts. The report supplies the reconciliation evidence for US-011 and RN-16.
