---
change_id: score-churn-risk
date: 2026-12-08
status: in-progress
owners: [Beatriz Holanda]
tags: [data-06, churn, scoring]
related_adrs: [ADR-0003, ADR-0006, ADR-0009]
openspec_change: openspec/changes/score-churn-risk/
---

# Score and publish churn risk (DATA-06)

## Objective

Estimate which active customers are approaching their segment's inactivity limit and publish an explainable risk batch for the existing churn consumers at least weekly when source coverage is ready.

## Change made

- Retrained balanced logistic regression offline on the DATA-05 monthly cutoffs with segment-based outcomes and a June 29, 2026 boundary for training label observation. The published JSON contains model parameters and business categories. TypeScript reuses the dataset's features and reproduces the Python score, band, and an applicable reason in Portuguese.
- Added an atomic churn calculation behind a transaction-level advisory lock. The scheduled and operator paths share source checks, six-day freshness, and persistence.
- Reused the in-process scheduler for daily churn attempts at startup and every 24 hours. The ERP sync runs hourly and shutdown waits for both jobs.
- Scoring waits for a local sync already in progress, skips an active receivable sync, and discards source reads when the sync records change during the read.
- The scorer and DATA-05 export share the spreadsheet payment limit. It subtracts seven days from the latest dated `PLANILHA` payment and caps the result at the calculation cutoff. Scoring logs the resulting date.

## Resulting behavior

- A due calculation adds one `RiscoChurn` row per active customer. All rows share the real execution timestamp and start with empty contact fields. The timestamp identifies the complete batch to the consumer and avoids the midnight timestamp used by the seed. A write failure rolls back the batch and preserves previous risk and contact history.
- A recent non-seed batch or missing source coverage prevents publication. A partial receivable sync with unresolved rows, a failed run that wrote receivables, or an interrupted run with unknown progress requires a later successful full sync. The scheduled and manual paths report an aggregate count or a safe skip reason.
- A customer with no purchases receives low risk directly. The RN-18 loss limit is 180 days for `Construtora`, after trimming the segment and ignoring case, and 90 days for other customers, including unknown segments. At the limit, the calculation assigns high risk directly. Below the limit, customers with purchase history receive the model score.
- An otherwise overdue spreadsheet receivable contributes to the overdue balance when its due date is on or before the spreadsheet payment limit. A later due date has unknown settlement status. With no dated spreadsheet payment, spreadsheet receivables contribute zero to the overdue balance. ERP receivables keep the existing as-of checks.
- A FRONT-10 alert opens a portfolio review. The salesperson marks a customer as lost.

## Impact

The server now writes risk snapshots for the existing churn consumer. The change adds a local operator command and requires Python 3.12 for training only. The model scores rank risk and determine bands. The scores have no probability calibration for display as a percentage chance.

## Validations executed

| Command                                                 | Recorded result                                                                                                                        |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`                                     | All matched files used Prettier style                                                                                                  |
| `pnpm verify`                                           | Typecheck and lint passed, 1,325 unit tests and 3 architecture tests passed, 25 OpenSpec items passed, OpenAPI and skill checks passed |
| `pnpm test:coverage`                                    | 98.48% statements (519/527) and 94.15% branches (290/308)                                                                              |
| `pnpm build`                                            | Typecheck and production compilation completed                                                                                         |
| `pnpm test:integration`                                 | 158 tests in 14 files passed on the first run                                                                                          |
| `ml/churn/.venv/bin/python -m pytest ml/churn/tests -v` | 12 tests passed on Python 3.12.10                                                                                                      |

The disposable database test published 103 rows for 103 active customers with one shared timestamp. There were 57 BAIXO, 4 MEDIO, and 42 ALTO rows. A same-day operator rerun and API restart added zero rows. Simulating six elapsed days published a second complete batch of 103 rows. Simulating five days added zero rows. A separate migrated database with a synthetic historical load and zero full receivable syncs exited with status 1, logged `missing-full-receivable-sync`, and added zero rows. The simulated dates were restored.

After applying the spreadsheet payment limit, the regenerated DATA-05 CSV from `.env.s3t06` matched the previous SHA-256 across 1,548 rows. A new `pnpm data:churn-score` run published one batch of 103 rows for 103 distinct active customers. Six preceding batches were shifted by seven days for the run, then all six original timestamps were restored.

| Source           | ALTO | MEDIO | BAIXO |
| ---------------- | ---: | ----: | ----: |
| Model            |   19 |     4 |    78 |
| 90-day rule      |    2 |     0 |     0 |
| No-purchase rule |    0 |     0 |     0 |
| Total            |   21 |     4 |    78 |

### Segment loss rules and retrained model

The regenerated dataset contains 1,565 rows. Compared with the previous 1,548 rows, 18 were added, one was excluded for incomplete observation, and six labels changed from 1 to 0. All differences are in construction rows. The feature values and the 60-day baseline match on all 1,547 common rows.

The disposable run published **103 rows** at `2026-12-09T01:13:13.284Z` using a Recife cutoff of 2026-12-08. The model assigned 18 ALTO, 8 MEDIO, and 75 BAIXO. Direct loss rules assigned one ALTO in each segment group. The calculation logged 2026-10-29 as the spreadsheet payment limit. All seven previous batch timestamps were restored for 721 rows.

| Command                                              | Result                                                                                                                   |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `pnpm format:check`                                  | Passed                                                                                                                   |
| `pnpm verify`                                        | 1,346 unit tests, 3 architecture tests, and 25 OpenSpec items passed. Typecheck, lint, OpenAPI, and skill checks passed. |
| `pnpm test:coverage`                                 | 1,346 tests passed. Coverage reached 98.13% statements and 94.06% branches.                                              |
| `pnpm build`                                         | Passed                                                                                                                   |
| `pnpm test:integration`                              | 158 tests in 14 files passed.                                                                                            |
| `ml/churn/.venv/bin/python -m pytest ml/churn/tests` | 18 tests passed.                                                                                                         |

### Spreadsheet payment limit verification

| Command                                                 | Result                                                                                                                            |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`                                     | All matched files used Prettier style                                                                                             |
| `pnpm verify`                                           | Typecheck and lint passed. 1,330 unit tests, 3 architecture tests, and 25 OpenSpec items passed. OpenAPI and skill checks passed. |
| `pnpm test:coverage`                                    | 98.10% statements and 93.94% branches                                                                                             |
| `pnpm build`                                            | Typecheck and production compilation completed                                                                                    |
| `pnpm test:integration`                                 | 158 tests passed in 14 files                                                                                                      |
| `ml/churn/.venv/bin/python -m pytest ml/churn/tests -v` | 12 tests passed on Python 3.12.10                                                                                                 |

## Related artifacts

- [OpenSpec proposal](../../openspec/changes/score-churn-risk/proposal.md), [design](../../openspec/changes/score-churn-risk/design.md), [specification](../../openspec/changes/score-churn-risk/specs/churn-risk-scoring/spec.md), and [tasks](../../openspec/changes/score-churn-risk/tasks.md)
- [Model validation and limitations](../data/churn-modelo.md)
- [ADR-0003](../adr/0003-in-process-erp-sync-schedule-with-database-lock.md), [ADR-0006](../adr/0006-churn-uses-current-customer-attributes.md), and [ADR-0009](../adr/0009-churn-operator-command-boundary.md)

## Usage

Run `pnpm data:churn-score` from the backend checkout with the target environment configured. To retrain manually, follow the [training guide](../../ml/churn/README.md) and review the resulting model artifact and aggregate validation report in a PR.

## Implementation notes

- In validation, the retrained model warned 4 of 8 customers at least 30 days early. The strict 60-day baseline warned 1 of 8 and the model without state warned 4 of 8. The published ALTO band had 50.0% precision and 57.9% coverage. Construction validation has three positive rows from one distinct customer, which limits interpretation of the segment results.
- The shared scheduler implements the execution pattern already recorded in ADR-0003. Moving the helper and adding a separately locked daily calculation use the existing infrastructure and introduce no new scheduling boundary, so the scheduler needs no separate ADR. The operator script introduces a durable dependency from a script to the churn module. ADR-0009 records that narrow exception as proposed pending the PM's approval.

## Follow-ups

- **S3T05 dashboard counts.** `latestRiskCounts()` needs to count only rows with the greatest `calculadoEm` and include only customers whose status is `ATIVO`, as required by the [S3T05 dashboard specification](../../openspec/changes/add-churn-risk-list/specs/sales-dashboard/spec.md#requirement-churn-risk-counts).
- **Full receivable sync on demand.** After a `PARCIAL` receivable sync with unresolved rows or a `FALHA` that wrote rows, churn keeps the preceding batch and logs the skip reason until another full sync succeeds. The current sync has no operator action to request a full run on an existing database. Adding that action is a separate task for the PM to consider.
- **Legacy settlements.** Can the PM obtain an updated spreadsheet with settlements for the legacy receivables? Reloading a complete, up-to-date settlement history would make the payment limit unnecessary.
- **Recent purchase drift.** How does the PM want to assess the remaining drift in recent purchase features once newer outcomes are available? The overdue balance rule leaves the purchases inferred from receivables unchanged.
