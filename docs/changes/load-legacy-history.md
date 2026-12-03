---
change_id: load-legacy-history
date: 2026-12-02
status: in-progress
owners: []
tags: [data-04, historical-data-load]
related_adrs: []
openspec_change: openspec/changes/load-legacy-history/
---

# Load and reconcile the legacy history (DATA-04)

## Objective

Load cleaned historical order items and receivables against authoritative ERP
data. Account for every source row so the sales and churn features can use the
accepted history.

## Change made

The `data:load` command reuses DATA-03 to clean the three input files. It resolves
customers and products against synchronized ERP data and looks up ERP orders
only for divergent order items. The load writes in batches and commits the
accepted data and the reconciliation report in the same transaction.

## Resulting behavior

- A customer code, CNPJ, or unique normalized name can resolve an order customer.
  A product needs a matching ERP code. Unresolved references, mismatched units,
  and quantities at least twenty times the product median for a sample of ten
  or more cleaned rows become pendencies.
- A legacy code with conflicting CNPJs leaves dependent orders and
  receivables pending when those CNPJs resolve to different ERP customers.
  Matching considers the valid identifiers available before deduplication.
- The customer file serves as a lookup. A row whose customer already exists in
  the ERP contributes a discard to the report.
- A matching ERP receivable takes precedence over the spreadsheet. The guarded
  insert preserves the ERP row when synchronization writes the same key during
  the load. A spreadsheet receivable without a customer can use the unique
  customer of an ERP receivable with the same number.
- Historical order items retain their cancellation flag. Loaded receivables
  have origin `PLANILHA` and a null ERP update timestamp.
- The persisted report groups correction and issue counts by type and retains
  original rows for discarded and pending entries. The command prints counts.
  A completed load with pending rows records a `PARCIAL` run and exits successfully.
- Each run replaces the whole spreadsheet history in the same transaction: it
  deletes every historical order item and every `PLANILHA` receivable, then
  writes the current result. A row that becomes pending after the files or the
  ERP data change leaves the history, and no order line is orphaned when an
  earlier item disappears. ERP receivables are never removed. A failed run rolls
  the deletion back and keeps the previous load.
- Repeating the load with the same files and ERP data keeps the history row
  counts and creates a separate run record with the same reconciliation.

## Impact

The change uses the existing history tables and `RegistroSincronizacao.relatorio`.
It adds an administrative command and a report shape for future consumers.
There is no database migration or HTTP contract change. Report access is confined
to the database and must follow the applicable access rules when a reader is
added.

A new ADR is not applicable. The command reuses the existing ERP client, schema,
and report storage. Its guarded writes and transaction boundaries are local to
the load.

## Validations executed

- Red: the command registration test failed on the missing package script.
  The matching and integration tests failed on their availability assertions
  before the implementations existed.
- Green and Refactor: `pnpm test scripts/data/tests/match-with-erp.test.ts scripts/data/tests/run-load.test.ts`
  reported 14 passed. `pnpm test:integration scripts/data/tests/load-history.integration.test.ts`
  reported 3 passed.
- PR #35 review: `pnpm test:integration scripts/data/tests/load-history.integration.test.ts`
  failed 3 of 6 tests in Red, on stale and orphaned rows left by the upsert-only
  load, and passed 6 in Green and Refactor. The technical failure test forces a
  PostgreSQL error on the run record insert and checks that the previous history
  is unchanged.
- Alias follow-up: `pnpm test scripts/data/tests/match-with-erp.test.ts --testNamePattern 'conflicting CNPJs'` failed in both source orderings during Red and passed both cases in Green and Refactor. The focused cleaning, matching, and command suites passed 71 tests.
- `pnpm format:check` reported `All matched files use Prettier code style!`.
- `pnpm verify` passed TypeScript and ESLint, 885 tests across 64 files, 3
  architecture tests, strict OpenSpec validation, and the OpenAPI and skill checks.
- `pnpm build` completed typechecking and the build compiler.
- `pnpm test:coverage` reported 885 passed and 99.62% line coverage in the configured shared-code scope.
- `pnpm test:integration` reported 95 passed across 9 files, and 98 after the
  PR #35 review.

The initial concurrent verification timed out in an existing password hash
test. That test file passed all 5 tests in isolation. The repeated verification
and coverage passed with `VITEST_MAX_WORKERS=2`.

The real-file validation used a disposable PostgreSQL database. The full ERP
sync read 120 customers, 60 products, and 513 receivables, with no sync errors or
pendencies. The registered command entry point
(`node --import tsx scripts/data/run-load.ts -- --input "<folder>"`)
ran twice. Both reports matched, and the row counts stayed at 14,964 historical
order items, 7,921 spreadsheet receivables, and 513 ERP receivables.

| File                                 |  Read | Loaded | Corrected | Discarded | Pending |
| ------------------------------------ | ----: | -----: | --------: | --------: | ------: |
| `Clientes - Comercial.xlsx`          |   130 |      0 |        46 |       127 |       3 |
| `Pedidos 2025-2026 - Comercial.xlsx` | 15359 |  14964 |      1429 |        27 |     368 |
| `titulos.csv`                        |  8313 |   7921 |      7964 |       349 |      43 |
| Total                                | 23802 |  22885 |      9439 |       503 |     414 |

Every file and the overall total satisfied `read = loaded + discarded + pending`.
Corrected rows are counted separately because a correction can accompany another
outcome.

## Related artifacts

- [Proposal](../../openspec/changes/load-legacy-history/proposal.md)
- [Historical data load specification](../../openspec/changes/load-legacy-history/specs/historical-data-load/spec.md)
- [Design](../../openspec/changes/load-legacy-history/design.md)
- [Tasks](../../openspec/changes/load-legacy-history/tasks.md)

## Usage

Use the intended database environment and run a full ERP sync. Put the three
source files in one folder, then run `pnpm data:load -- --input "<folder>"`.
Check the per-file totals in the terminal and inspect the `CARGA_HISTORICO` run
in the database when row-level triage is needed.

## Implementation notes

The project manager decided on 2026-12-03, in the PR #35 review, that each
load replaces the spreadsheet history instead of upserting it, so a rerun after
the files or the ERP change cannot keep stale or orphaned rows. The real-file
validation above predates that decision; the integration tests cover the
replacement.

The project manager requested a live check before using a name-based fallback.
The ERP catalog returned 60 products with 60 distinct nonblank codes and 60
descriptions. The load therefore matches products by ERP code. The ERP order
details request returned HTTP 404 for each of five order numbers sampled from
receivables. The suggested product selection concerns the panel interaction.
