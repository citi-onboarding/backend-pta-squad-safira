## 1. SDD

- [x] 1.1 Review the DATA-06 card, plan, DATA-05 export and coverage rules, S3T05 consumer contract, and ADR-0003 and ADR-0006. Write the proposal, design, and scoring specification.
- [x] 1.2 Validate the change with strict OpenSpec validation and run `pnpm format:check`.
- [x] 1.3 Record DistriLux's answer to question 18 and the PM-approved segment loss, outcome coverage, early-warning, and spreadsheet rules.
- [x] 1.4 Specify the spreadsheet payment limit and five overdue balance scenarios. Record the legacy settlements and recent purchase drift as limitations and open questions for the PM.
- [x] 1.5 Audit construction coverage and the expanded validation population using aggregate-only, read-only checks on the disposable database. Record the population, training observation boundary, and validation limitation in the design.

## 2. Red

- [x] 2.1 Set up a local Python 3.12 virtual environment and the pytest runner. Write pytest cases for the purged temporal split, exclusion of non-predictors, training-only preprocessing, required JSON fields, and privacy of the artifact. Use synthetic data.
  - The environment uses Python 3.12.10. Red includes the pinned requirements and Git ignore rules for the virtual environment and caches.
- [x] 2.2 Add synthetic validation cases for the 60-day and 30-day boundaries, distinct-customer early-warning counts, and precision and coverage denominators.
- [x] 2.3 Write Vitest parity checks for three explicit synthetic feature rows. Exercise a real zero versus an empty numeric value, unseen categories, and the DATA-05 precision for revenue variation.
  - The three cases import `score.ts`. Green fills the pending expected probabilities and bands from the Python output for the exported model.
- [x] 2.4 Write Vitest cases for all six specific Portuguese reasons, the generic reason, and skipping a contradictory leading contribution. Cover the provisional no-purchase and at-least-90-days outcomes.
- [x] 2.5 Write Vitest cases for missing history or a full sync, unresolved partial runs despite later incremental success, a recent non-seed batch, seed-only freshness, and one real timestamp for a calculation. Cover startup and daily attempts, same-day restarts, and the six-to-seven-day cadence with fake time.
- [x] 2.6 Write PostgreSQL integration cases for one new row per active customer, shared `calculadoEm`, empty contact fields, preservation of earlier rows, atomic rollback on failure, and serialized concurrent attempts.
- [x] 2.7 Run the focused pytest, Vitest, and PostgreSQL checks. Record the expected failures before starting Green.
  - `ml/churn/.venv/bin/python -m pytest -q --tb=line ml/churn/tests` reported 7 failed. Each reached the assertion for the missing `ml/churn/train.py`.
  - `pnpm test src/shared/churn/score.test.ts src/modules/churn/churn.test.ts src/modules/churn/churn.schedule.test.ts` reported 29 failed. The missing modules were `score.ts` (14), `churn.service.ts` (12), and `start-schedule.ts` (3).
  - `pnpm test:integration src/modules/churn/churn.integration.test.ts` reported 3 failed on the missing `churn.service.ts` after the disposable PostgreSQL database applied migrations and prepared the synthetic fixtures.
- [x] 2.8 Write focused unit tests for the five spreadsheet payment limit scenarios. Run them and record the assertion failures and strict OpenSpec validation result.
  - `pnpm test src/shared/churn/churn-features.test.ts --reporter=verbose` reported 2 failed and 3 passed. The assertions for a spreadsheet due date after the payment limit and for missing dated spreadsheet payments both expected 0 cents and received 1,000 synthetic cents. The before-limit, on-limit, and ERP scenarios passed.
  - `pnpm spec:validate` reported 25 passed and 0 failed.
- [x] 2.9 Add synthetic tests for the updated loss limits, dataset eligibility and labels, training observation boundary, early-warning boundaries, direct risk, and the spreadsheet limit and its log. Mark the three parity expectations for regeneration in Green. Run strict OpenSpec validation, pytest, and focused Vitest and record the assertion failures.
  - `pnpm spec:validate` passed all 25 items. Pytest reported 1 failed and 17 passed. At construction day 150, the model and baseline both counted zero early warnings instead of one.
  - Focused Vitest reported 9 failed, 56 passed, and 3 parity cases skipped. The assertions caught the 179-day population exclusion, the complete and incomplete construction labels, the training row retained past its observation boundary, direct high risk at construction days 90 and 179, the missing seven-day allowance, and both missing effective-date log entries.

## 3. Green

- [x] 3.1 Prepare `distrilux_s3t06_treino` as a disposable PostgreSQL database. Use `pnpm db:migrate:deploy`, then `pnpm dev` and verify a complete successful ERP receivable sync with zero skipped rows. Run `pnpm data:load -- --input "<private spreadsheet folder>"` with the PM-provided real files. The history load replaces historical orders and spreadsheet receivables, so keep it on the disposable database. Follow [the DATA-05 recovery guide](../../../docs/data/churn-variaveis.md#restore-coverage-in-a-disposable-database).
  - The isolated database used `.env.s3t06`. The full receivable sync reported `SUCESSO`, 544 rows read, and zero pending, error, or skipped rows. The history load ran after the API stopped.
- [x] 3.2 Run `pnpm data:churn-dataset -- --output "data/churn-dataset"` and confirm the CSV stays private and Git-ignored. Record aggregate coverage and counts. Keep all source files outside the repository and all real customer rows out of fixtures, logs, docs, and the exported model.
  - The private CSV contains 1,548 rows and 81 positive labels across 14 monthly cutoffs. The per-cutoff totals match the DATA-05 reference and appear in [the aggregate model report](../../../docs/data/churn-modelo.md).
- [x] 3.3 Use the Python environment pinned in Red to implement `train.py`, fit on the fixed training cutoffs, and evaluate the model against the baseline on validation. Export `src/shared/churn/churn-model.json`, fill the three parity expectations with Python's results, and record the observed split, thresholds, comparison, precision, coverage, and limitations in `docs/data/churn-modelo.md`.
  - The Python 3.12 suite passed all seven tests with warnings treated as errors. The three focused Vitest parity cases reach the missing `score.ts` import in task 3.4.
- [x] 3.4 Move the pure DATA-05 feature calculations into `src/shared/churn/churn-features.ts` with `git mv` and keep the dataset export using them through its existing entry point. Implement `score.ts` and the contribution-based reasons.
  - The regenerated private CSV matched the original SHA-256. All three Python parity cases passed.
- [x] 3.5 Implement `recalcularRisco()` in `src/modules/churn/` with the coverage checks, distinct churn transaction lock, non-seed freshness, provisional outcomes, and atomic persistence. Reuse the existing `RiscoChurn` schema.
  - S3T05 can reuse `VERSAO_MODELO_SEED` from `src/shared/churn/model-version.ts`.
- [x] 3.6 Move the scheduler to `src/shared/schedule/start-schedule.ts`, preserve the ERP sync interval and shutdown, and wire the optional daily churn schedule into `create-app.ts` and `server.ts`. Add `scripts/data/run-churn-score.ts` and the `pnpm data:churn-score` entry point. Record the module import for PM approval.
  - The operator script imports the churn service and repository directly. This exception needs PM approval in the PR.
- [x] 3.7 Rerun the Red checks, the existing DATA-05 and ERP sync regressions, and typecheck. Record the passing results.
  - Python 3.12 passed 8 tests with warnings treated as errors, including the comparison without state. Typecheck passed.
  - The focused churn, DATA-05, and ERP sync unit suite passed 174 tests. The corresponding PostgreSQL integration suite passed 25 tests.
  - Full verification passed with 1,321 unit tests, 3 architecture tests, and 25 OpenSpec items. The full PostgreSQL suite passed all 158 tests on retry. Build and the production container smoke test passed.
- [x] 3.8 After explicit approval for Green, provide the database-wide spreadsheet payment limit and receivable origin to the shared feature calculation. Apply the overdue balance rule and rerun the focused tests, typecheck, and strict OpenSpec validation.
  - The focused feature, scorer, and dataset suite passed 38 tests. Typecheck and strict OpenSpec validation passed.
- [x] 3.9 Regenerate the private CSV from the same frozen training source and verify that its SHA-256 matches the baseline CSV. Record the comparison without exposing customer rows.
  - The regenerated CSV from `.env.s3t06` matched the baseline SHA-256 across 1,548 rows.
- [x] 3.10 Run the scorer in the disposable database with the six previous batches shifted by seven days. Record the aggregate outcomes, restore the original timestamps, and document the limitations and PM questions.
  - The new batch had 103 rows. The model assigned 19 ALTO, 4 MEDIO, and 78 BAIXO. The 90-day rule added 2 ALTO, and the no-purchase rule added zero. All six original timestamps were restored, covering 618 preceding rows.
- [x] 3.11 Run the full validation gates for the spreadsheet payment limit and record the results.
  - `pnpm format:check`, `pnpm verify`, and `pnpm build` passed. Verification included 1,330 unit tests, 3 architecture tests, and 25 OpenSpec items.
  - `pnpm test:coverage` passed with 98.10% statements and 93.94% branches. `pnpm test:integration` passed all 158 tests in 14 files. Pytest passed all 12 tests using the Python 3.12.10 virtual environment.
- [x] 3.12 After approval for Green, implement the single shared loss rule, revised population and labels, partition exclusion counts, early-warning validation, direct scoring, and effective spreadsheet limit and logging.
- [x] 3.13 Regenerate the private CSV from the same frozen source. Check that additions, removals, and changes affect only construction rows, that only `rotulo` changes on common rows, and that common-row variables and `regraMaisDe60Dias` match. Retrain the model, refresh the three Python parity expectations, and update the report with the partition exclusions and the construction counts and limitation from the design. Rerun the focused tests and typecheck.
  - The in-memory CSV comparison found 1,565 rows versus 1,548. Eighteen additions, one exclusion for incomplete observation, and six label changes from 1 to 0 were confined to construction rows. Feature values and the baseline matched on the 1,547 common rows. Focused Vitest passed all 68 tests, including three refreshed parity cases, and typecheck passed.
- [x] 3.14 Verify the retrained model with the operator command on the disposable database. Restore previous batch timestamps and record the batch and read-only contribution and purchase-source analyses.
  - The batch added 103 rows at `2026-12-09T01:13:13.284Z`. It contained 18 ALTO, 8 MEDIO, and 75 BAIXO from the model and 2 ALTO from the direct loss rules. The effective spreadsheet date was 2026-10-29. All seven preceding timestamps were restored across 721 rows.

## 4. Refactor

- [x] 4.1 Review the moved feature and schedule code for duplicated logic and preserve the DATA-05 CSV shape, score parity, existing ERP cadence, and graceful shutdown. Check transaction and freshness boundaries.
  - The dataset label and PRD reconciliation share the repurchase deadline check. Coverage reads already use the shared query. The six-day freshness check and batch write still run under the same transaction lock, and the regenerated private CSV matched the previous SHA-256.
- [x] 4.2 Rerun the affected pytest, Vitest, and PostgreSQL checks, including the DATA-05 export and synchronization regressions. Record the results.
  - Pytest passed 8 tests. Full verification passed 1,321 unit tests, 3 architecture tests, and 25 OpenSpec items. PostgreSQL integration passed all 158 tests on the first run.
  - Build and the production container smoke test passed. The moved churn test doubles were absent from both the compiled output and the production image.
- [ ] 4.3 After approval for Refactor, review the shared threshold and cutoff logic for duplication and rerun the focused checks.

## 5. Consolidation

- [x] 5.1 Finalize `ml/churn/README.md` with the Python 3.12 environment, training and pytest commands, and private data workflow. Confirm that retraining remains a manual model-export pull request.
- [x] 5.2 On the disposable database with real history and reconciled ERP coverage, run `pnpm data:churn-score` and verify through aggregate counts that it scored every active customer in one batch. Check that a same-day restart does not publish a second batch and verify the six-to-seven-day cadence with a controlled clock or elapsed time and intervening restarts.
  - The manual check added 103 rows for 103 active customers with one shared timestamp. Same-day reruns, startup, and a five-day-old calculation added zero rows. A six-day-old calculation allowed a new complete batch. The separate database without a full sync added zero rows and exited with status 1. The daily cadence with intervening restarts also passed the fake-timer tests.
- [x] 5.3 Run `pnpm format:check`, `pnpm verify` (including typecheck and strict OpenSpec validation), `pnpm test:coverage`, `pnpm build`, and `pnpm test:integration`. Run `python -m pytest ml/churn/tests` from the Python 3.12 virtual environment and record its output separately for the PR.
  - All gates passed after the review fixes. Verification ran 1,325 unit tests, 3 architecture tests, and 25 OpenSpec items. Coverage was 98.48% statements and 94.15% branches. Integration passed 158 tests and the Python 3.12 suite passed 12 tests.
- [x] 5.4 Write `docs/changes/score-churn-risk.md`, update the change index, and evaluate the ADR criteria for the shared scheduler and proposed script boundary. Preserve the decisions in ADR-0003 and ADR-0006.
  - The scheduler applies ADR-0003. Proposed ADR-0009 records the scoped operator-script exception for PM approval.
- [ ] 5.5 Prepare one English PR description against `develop` with F26 and the card's F10 discrepancy, the model comparison, validation outputs, and the rationale for one real `calculadoEm` per batch and rollback on collision. Prepare the handoffs for FRONT-10, FRONT-07, MOB-02, and QA-01. Obtain peer approval before PM review and obtain PM approval for the new script import.
- [x] 5.6 Verify the revised scoring change with the project gates, strict OpenSpec validation, and pytest. Include the portfolio review and salesperson ownership in the FRONT-10 handoff.
  - Format, verify, coverage, build, and integration passed. Verification passed 1,346 unit tests, 3 architecture tests, and 25 OpenSpec items. Coverage reached 98.13% statements and 94.06% branches. Integration passed all 158 tests, and pytest passed all 18 tests. The change document records that the alert opens a portfolio review and the salesperson marks a customer as lost.
