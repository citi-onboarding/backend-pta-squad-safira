---
change_id: build-churn-dataset
date: 2026-12-03
status: in-progress
owners: [Luana Allatta Guerra]
tags: [data-05, churn, dataset]
related_adrs: [ADR-0006]
openspec_change: openspec/changes/build-churn-dataset/
---

# Build the churn dataset (DATA-05)

## Objective

Generate reproducible monthly customer snapshots for DATA-06 and compare the labeled history with the PRD reference counts and the 60-day baseline.

## Change made

Added a TypeScript CLI, deterministic dataset builder, and tests for source boundaries, feature windows, labels, coverage, and export validation. The CLI reads a repeatable, read-only PostgreSQL snapshot and publishes an ignored CSV through a temporary sibling.

## Resulting behavior

- The observed issue dates determine which titles are included across both origins. The database keeps one title per `(numero, parcela)` and the customer-order pair identifies one purchase.
- Month-end snapshots contain as-of purchase and payment features, the 60-day rule, and the churn target for eligible purchasing customers: 90 days, or 180 for construction companies (question 18, answered on 2026-12-08). A construction company is left out of a cutoff without 180 observed days after it; the PRD reconciliation keeps 90 days for every segment.
- Every cutoff uses the segment and state available when the dataset is generated. Segment values are trimmed before export. Explicit inactive or blocked segment labels become `desconhecido`. The CSV contains an internal customer identifier, and the terminal shows aggregate counts.
- The export requires a completed legacy load and a successful full ERP receivable synchronization. It refuses export after a later partial ERP run that reported skipped titles, even if a subsequent incremental sync succeeded.
- The command revalidates the output path after reading the database and before creating directories.
- The CSV reports `variacaoFaturamentoPct` to two decimal places and leaves undefined values blank.
- The verified database yielded 1,548 rows and 81 positives across 14 cutoffs from 2025-07-31 through 2026-08-31. PRD checks returned 34 customers during the period and 11 on 2026-09-30, with a partial-history notice for the first observed issue on 2025-01-02.
- The audit found 0 spreadsheet titles on or after 2026-10-01 and 0 earlier ERP titles. After the approved changes, segment and state populated 84 previously blank rows. The other fields matched the earlier export, and repeating the final export produced identical bytes.

## Impact

The CSV is an operator-local training input for DATA-06. Database access is read-only and uses the existing schema and synchronized receivables. Rollout consists of running the command after a reconciled history load and sync. Remove the generated artifact to withdraw an export.

## Validations executed

- Red: `pnpm test scripts/data/tests/build-churn-dataset.test.ts` reported 10 expected failures while the builder, CLI, and package script were absent.
- Green: the same command reported 10 passing tests. The PRD reconciliation formerly discarded purchases before January 2025. It now keeps earlier known purchases when their 90-day deadline falls within the reference period and when they are the last purchase known on 2026-09-30.
- Refactor: the same file reported 12 passing tests. The CSV matched the Green export byte for byte, and a redirected output directory and insufficient coverage were rejected in separate smoke checks.
- `pnpm format:check` reported `All matched files use Prettier code style!`.
- The review follow-up fast-forwarded the branch to `origin/develop` at `24fe599` before validation.
- The approved source and customer changes turned four focused unit failures and one PostgreSQL failure into passes. The earlier CLI also failed the partial PRD coverage test, which passed after the diagnostic was added. The OpenSpec tasks record each command and result.
- `pnpm verify` completed typechecking and ESLint, with 980 passing unit tests in 69 files, 3 passing architecture tests, and 17 passing strict OpenSpec items. OpenAPI and skill checks completed successfully. An existing DATA-02 determinism test timed out during the initial implementation. It passed in isolation and on the retry with fewer local Vitest workers.
- `pnpm build` completed typechecking and TypeScript compilation.
- `pnpm test:coverage` reported 980 passing tests and 99.65% line coverage in the configured scope.
- `pnpm test:integration` reported 108 passing tests in 11 files, including all four DATA-05 PostgreSQL cases. This is a local gate. The GitHub Actions quality job runs formatting, `pnpm verify`, and build.
- `pnpm data:churn-dataset -- --output data/churn-dataset` ran against the disposable PostgreSQL database populated from the live ERP and real legacy spreadsheets. The command reported the expected PRD counts and Git confirmed that the resulting file was ignored.

Checklist coverage in [the dataset tests](../../scripts/data/tests/build-churn-dataset.test.ts):

- Purchase grouping: `groups October installments per customer and retains each title value`.
- Current customer attributes: `uses current customer attributes and measures payments in the preceding 365 days` and `replaces the status segment %j with unknown`.
- Features as of each cutoff: `keeps future purchases, installments, and payments out of historical features`.
- Churn and baseline: `uses the day-90 purchase boundary, the strict 60-day baseline, and historical eligibility`.
- Export privacy and determinism: `writes a deterministic private CSV and prints aggregate counts`.
- CSV revenue precision: `exports revenue variation with two decimal places and leaves it blank without prior revenue`.
- PRD reference counts: `uses earlier known purchases to reconcile the benchmark period`, `reconciles unique churned and still inactive customers from the same history`, and `reports a partial PRD comparison when observation starts after the reference period begins`.

The [PostgreSQL integration tests](../../scripts/data/tests/churn-dataset.integration.test.ts) cover:

- September ERP and spreadsheet titles, October titles across origins for one order, and current segment and state at an older cutoff: `uses PostgreSQL to export September and October purchases without counting installments twice`.
- The month-end cutoff with a successful sync after midnight UTC: `counts the last complete business day in Recife rather than the UTC day`.
- Missing ERP coverage: `rejects an incremental success after a partial run with unresolved receivables` and `rejects export when only an incremental success is recorded`.

## Related artifacts

- [Proposal](../../openspec/changes/build-churn-dataset/proposal.md)
- [Dataset specification](../../openspec/changes/build-churn-dataset/specs/churn-risk-dataset/spec.md)
- [Design](../../openspec/changes/build-churn-dataset/design.md)
- [Tasks and TDD evidence](../../openspec/changes/build-churn-dataset/tasks.md)
- [Feature definitions, validation, and proposed split](../data/churn-variaveis.md)
- [ADR-0006: Use current customer attributes for churn](../adr/0006-churn-uses-current-customer-attributes.md)

## Usage

Complete DATA-04 and BACK-04 in the intended local database, then run `pnpm data:churn-dataset -- --output "data/churn-dataset"`. Use the [feature guide](../data/churn-variaveis.md) for schema, error behavior, and reproducibility details.

## Implementation notes

### Review follow-up

The local CITi review and a read-only `codex review` examined the diff against `origin/develop`. The follow-up aligned the guide with the approved source and customer rules, added the partial-history diagnostic, and documented private Windows destination permissions. The [design](../../openspec/changes/build-churn-dataset/design.md#review-decisions) records operational limits, including current receivable versions and recovery after incomplete ERP coverage. The PR follow-up clarified January coverage, reconciled the ERP audit total with the export, fixed the feature guide tables, and confirmed that formatting the revenue percentage changed only that CSV column.

### DATA-06 handoff

Run `pnpm data:churn-dataset -- --output "data/churn-dataset"` after verifying DATA-04 and BACK-04 coverage. The CLI produces the private `churn-dataset.csv` on exit code 0. On exit code 1, follow the coverage or configuration diagnostic and preserve any previously completed CSV. Train with `rotulo`, compare `regraMaisDe60Dias`, exclude `clienteId` from predictors, and use the documented temporal split. Evaluate the 90-day rule by current `segmento`, retain `uf` for management reporting, and preserve the `desconhecido` mapping during scoring. Fernanda answered on 2026-12-08: 180 days for construction companies and 90 for the rest, in `src/shared/churn/churn-window.ts`. DATA-06 owns training, scoring, and storing `RiscoChurn`.

### FRONT-10 handoff

The eventual scoring output and contract from DATA-06 are the integration point for FRONT-10. Coordinate the risk fields and refresh schedule with DATA-06. Keep the operator CSV private to the data workflow.
