---
change_id: score-churn-risk
date: 2026-12-08
status: in-progress
owners: [Beatriz Holanda]
tags: [data-06, churn, scoring]
related_adrs: [ADR-0003, ADR-0006, ADR-0010]
openspec_change: openspec/changes/score-churn-risk/
---

# Score and publish churn risk (DATA-06)

## Objective

Estimate which active customers are approaching their segment's inactivity limit and publish an explainable risk batch for the existing churn consumers at least weekly when source coverage is ready.

## Change made

- Retrained balanced logistic regression offline on the DATA-05 monthly cutoffs with segment-based outcomes and a June 29, 2026 boundary for training label observation. The published JSON contains model parameters and business categories. TypeScript reuses the dataset's features and reproduces the Python score, band, and an applicable reason in Portuguese.
- Added an atomic churn calculation behind a transaction-level advisory lock. The scheduled and operator paths share source checks, six-day freshness, and persistence.
- Reused the in-process scheduler for daily churn attempts at startup and every 24 hours. The ERP sync runs hourly and shutdown waits for both jobs.
- Scoring waits for a local sync already in progress, skips an active receivable sync, and discards source reads when the sync records change during the read. The coverage query starts at the latest clean full receivable sync and checks for a completed history load.
- The December 9 review consolidated calendar arithmetic on `addDays` and renamed the scoring entry point to `recalculateChurnRisk` at the PM's request. Scheduled and manual errors include structured details from `loggableError`. The existing 30-minute `ABANDONED_AFTER_MS` now comes from `src/shared/sync/sync-run-timeouts.ts` for both sync and scoring.
- Regenerated the private CSV and retrained the model. Python and TypeScript verify the segment windows against the same synthetic examples.
- The scorer and DATA-05 export share the spreadsheet payment limit. It subtracts seven days from the latest dated `PLANILHA` payment and caps the result at the calculation cutoff. Scoring logs the resulting date.

## Resulting behavior

- A due calculation adds one `RiscoChurn` row per active customer. All rows share the real execution timestamp and start with empty contact fields. The timestamp identifies the complete batch to the consumer and avoids the midnight timestamp used by the seed. A write failure rolls back the batch and preserves previous risk and contact history.
- A recent non-seed batch or missing source coverage prevents publication. After the required full baseline, a partial receivable sync with pending rows or errors, or a failure that may have written data, blocks until a clean receivable sync starts at or after the run's finish. The scheduled and manual paths report an aggregate count or a safe skip reason.
- Weekly scoring blocks when an in-progress receivable sync started 30 minutes ago or more recently, when an abandoned one is still marked in progress (it may have written pages), or when the latest clean success finished more than 24 hours ago. The dataset export blocks on an in-progress sync at any age and accepts an older clean success. After a scheduled skip because a receivable sync is in progress or changed during the read, churn retries after five minutes, up to six times. Shutdown cancels a pending retry.
- A customer with no purchases receives low risk directly. The RN-18 loss limit is 180 days for segments beginning with `constru`, after trimming and ignoring case, and 90 days for all others, including unknown segments. At the limit, the calculation assigns high risk directly. Below the limit, customers with purchase history receive the model score.
- An otherwise overdue spreadsheet receivable contributes to the overdue balance when its due date is on or before the spreadsheet payment limit. A later due date has unknown settlement status. With no dated spreadsheet payment, spreadsheet receivables contribute zero to the overdue balance. ERP receivables keep the existing as-of checks.
- A `PAGO` receivable without a payment date counts as settled for the overdue balance and is excluded from the delay metrics.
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

### December 8 segment loss rules and model validation

The regenerated dataset contains 1,565 rows. Compared with the previous 1,548 rows, 18 were added, one was excluded for incomplete observation, and six labels changed from 1 to 0. All differences are in construction rows. The feature values and the 60-day baseline match on all 1,547 common rows.

The disposable run published **103 rows** for 103 active customers at `2026-12-09T01:13:13.284Z` using a Recife cutoff of 2026-12-08. The calculation logged 2026-10-29 as the spreadsheet payment limit. All seven previous batch timestamps were restored for 721 rows.

| Segment             | Scoring source           | ALTO | MEDIO | BAIXO |
| ------------------- | ------------------------ | ---: | ----: | ----: |
| Regular and unknown | Model                    |   16 |     7 |    45 |
| Regular and unknown | Direct 90-day loss rule  |    1 |     0 |     0 |
| Regular and unknown | No-purchase rule         |    0 |     0 |     0 |
| Construtora         | Model                    |    2 |     1 |    30 |
| Construtora         | Direct 180-day loss rule |    1 |     0 |     0 |
| Construtora         | No-purchase rule         |    0 |     0 |     0 |
| Total               | All sources              |   20 |     8 |    75 |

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

### December 9 review and retraining

This retrain uses the segment loss window and full follow-up requirement from #62, treats undated `PAGO` receivables as settled for the overdue balance and excludes them from the delay metrics, and uses `normalizeSegment` in both the CSV and the score.

The disposable database passed the read-only coverage check. The export produced 1,454 rows across 14 cutoffs, compared with 1,565 rows on December 8. Source coverage ran from 2025-01-02 through 2026-12-07. Incomplete follow-up excluded one training row and all 111 construction validation rows. Training and excluded-partition row and label counts match the December 8 export. PRD reconciliation matched the 34 period cases and 11 September cases. The trainer exported model `churn-logreg-2026-12-09-a13c373498ac`.

| Command                                              | Result                                                                                                                                               |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`                                  | All matched files used Prettier style.                                                                                                               |
| `pnpm verify`                                        | Typecheck and lint passed. 1,625 unit tests in 92 files, 3 architecture tests, and 28 strict OpenSpec items passed. OpenAPI and skill checks passed. |
| `pnpm test:integration`                              | 231 tests in 17 files passed.                                                                                                                        |
| `ml/churn/.venv/bin/python -m pytest ml/churn/tests` | 19 tests passed after training and again after the documentation update. The virtual environment used Python 3.12.10.                                |
| `pnpm test:coverage`                                 | 1,625 tests passed. Coverage reached 98.26% statements and 94.57% branches.                                                                          |
| `pnpm build`                                         | Typecheck and production compilation completed.                                                                                                      |

The Node gates used the local Node.js 24.22.1. The first `pnpm verify` run hit `listen EPERM` in HTTP tests. The rerun passed with loopback access.

#### Comparison with the previous validation

| Measure                                      | December 8 training | December 9 training |
| -------------------------------------------- | ------------------: | ------------------: |
| Validation rows                              |                 322 |                 211 |
| Positive validation rows                     |                  19 |                  16 |
| Customers with a positive validation outcome |                   8 |                   7 |
| Model early warnings                         |                 4/8 |                 3/7 |
| 60-day rule early warnings                   |                 1/8 |                 0/7 |
| ALTO precision                               |       11/22 (50.0%) |        8/19 (42.1%) |
| ALTO coverage                                |       11/19 (57.9%) |        8/16 (50.0%) |
| 60-day rule precision                        |        8/16 (50.0%) |        5/13 (38.5%) |
| 60-day rule coverage                         |        8/19 (42.1%) |        5/16 (31.2%) |

The December 8 validation included 111 construction rows with three positive outcomes from one customer. Within the regular and unknown cohort, the model and 60-day rule each have the same precision, coverage, and early-warning counts in both runs. Both risk thresholds match to four decimal places. [Aggregate validation report](../data/churn-modelo.md)

#### Reproduction and operator validation

Running `train.py` with the same private CSV and `--incomplete-outcomes 1 0 111` produced a byte-identical report at the temporary `--report` path. The model parameters matched the tracked JSON, and all 21 Python tests passed.

The first operator attempt returned `recent-calculation` with zero new rows. With the previous batches temporarily older than six days and the latest clean receivable sync finish set to 25 hours earlier, the C2 check returned `stale-receivable-sync` and wrote zero rows. The original sync finish was restored exactly. The next incremental receivable sync completed with `SUCESSO`, 24 rows read, zero pending rows, and zero errors. The operator command then wrote 103 rows for 103 active customers with one calculation timestamp. The same-day rerun returned `recent-calculation` and wrote zero rows. All 824 original timestamps across eight previous batches matched the backups after restoration.

## Related artifacts

- [OpenSpec proposal](../../openspec/changes/score-churn-risk/proposal.md), [design](../../openspec/changes/score-churn-risk/design.md), [specification](../../openspec/changes/score-churn-risk/specs/churn-risk-scoring/spec.md), and [tasks](../../openspec/changes/score-churn-risk/tasks.md)
- [Model validation and limitations](../data/churn-modelo.md)
- [ADR-0003](../adr/0003-in-process-erp-sync-schedule-with-database-lock.md), [ADR-0006](../adr/0006-churn-uses-current-customer-attributes.md), and [ADR-0010](../adr/0010-churn-operator-command-boundary.md)

## Usage

Run `pnpm data:churn-score` from the backend checkout with the target environment configured. To retrain manually, follow the [training guide](../../ml/churn/README.md) and review the resulting model artifact and aggregate validation report in a PR.

## Implementation notes

- The shared scheduler implements the execution pattern already recorded in ADR-0003. Moving the helper and adding a separately locked daily calculation use the existing infrastructure and introduce no new scheduling boundary, so the scheduler needs no separate ADR. The PM approved the operator script's import from `src/modules/churn/` in the PR review. ADR-0010 records that exception.

## Follow-ups

- **Full receivable sync on demand.** Once a clean full baseline exists, a later clean sync can clear a blocking failure or partial run, including when the later run is incremental. An operator-triggered full sync remains a follow-up for re-establishing the baseline on an existing database with historical gaps.
- **Legacy settlements.** Can the PM obtain an updated spreadsheet with settlements for the legacy receivables? Reloading a complete, up-to-date settlement history would make the payment limit unnecessary.
- **Recent purchase drift.** How does the PM want to assess the remaining drift in recent purchase features once newer outcomes are available? The overdue balance rule leaves the purchases inferred from receivables unchanged.
