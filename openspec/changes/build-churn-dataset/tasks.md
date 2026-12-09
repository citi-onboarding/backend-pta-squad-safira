## 1. SDD

- [x] 1.1 Audit the DATA-05 task against the historical load, ERP synchronization, and current customer attributes.
- [x] 1.2 Confirm the 365-day feature windows and the treatment of customer attributes unavailable at a cutoff.
- [x] 1.3 Prepare a disposable synchronized PostgreSQL database and compare the preliminary aggregates with the PRD.
- [x] 1.4 Validate the completed change artifacts with the strict OpenSpec validator.

## 2. Red

- [x] 2.1 Have the developer write `scripts/data/tests/build-churn-dataset.test.ts` for source selection, purchase grouping, cutoff coverage, feature windows, leakage, threshold labels, the baseline rule, and the PRD benchmark semantics.
- [x] 2.2 Have the developer test CSV columns, private output and diagnostics, deterministic ordering, safe target paths, and failed or incomplete exports through the CLI boundary.
- [x] 2.3 Run the narrow tests and capture the expected failures.
  - `pnpm test scripts/data/tests/build-churn-dataset.test.ts -t "uses the correct source"` reported `1 failed | 9 skipped (10)`. The builder availability assertion received `false`.
  - `pnpm test scripts/data/tests/build-churn-dataset.test.ts` reported `10 failed (10)`. The availability assertions failed for the absent builder and CLI, and the package command assertion received `undefined`.

- [x] 2.4 Cover a known pre-period purchase that affects the PRD reconciliation.
  - `pnpm test scripts/data/tests/build-churn-dataset.test.ts -t "uses earlier known purchases"` reported `1 failed | 10 skipped (11)`. Discarding purchases from before January 2025 yielded zero churn events during the reference period and zero inactive customers at the September cutoff. The fixture has one customer whose 90-day deadline falls within the period and two inactive customers at the cutoff.

## 3. Green

- [x] 3.1 Implement `scripts/data/build-churn-dataset.ts` to produce the specified rows and aggregate checks.
- [x] 3.2 Implement `scripts/data/run-churn-dataset.ts` with dotenv, the existing database factory, protected CSV output, and summary counts.
- [x] 3.3 Add `data:churn-dataset` to `package.json` and the in-repository CSV directory to `.gitignore`.
- [x] 3.4 Run the same tests and capture the passing results.
  - `pnpm test scripts/data/tests/build-churn-dataset.test.ts -t "uses the correct source"` reported `1 passed | 9 skipped (10)`.
  - `pnpm test scripts/data/tests/build-churn-dataset.test.ts` reported `10 passed (10)`. Typechecking and targeted ESLint completed successfully.
  - `pnpm data:churn-dataset -- --output data/churn-dataset` produced 1,548 rows and reported 34 observed in the PRD period and 11 on 2026-09-30. Git recognized the CSV as ignored.

- [x] 3.5 Keep known purchases before the reference period when computing benchmark events and the September snapshot.
  - The same narrow command reported `1 passed | 10 skipped (11)`. The full test file reported `11 passed (11)`. The real export stayed byte-identical and the two PRD totals stayed at 34 and 11.

## 4. Refactor

- [x] 4.1 Review calendar boundaries, as-of joins, repeated order references, and file handling while preserving the contract.
- [x] 4.2 Rerun the affected tests and capture the results.
  - The same focused and full tests passed. The PostgreSQL export matched the Green CSV byte for byte (1,548 rows, PRD 34 and 11).

- [x] 4.3 Use Zod at the command argument boundary without changing the output contract.
  - The blank-output test passed without calling the database reader. The full DATA-05 test file reported `12 passed (12)`, and the CLI reproduced the same 1,548 rows byte for byte.

## 5. Consolidation

- [x] 5.1 Run formatting, verification including typecheck, coverage, build, strict OpenSpec validation, and applicable PostgreSQL integration checks.
- [x] 5.2 Run the shipped command against the disposable database loaded from the real sources. Record rows and positives by cutoff, observed PRD values, any gaps, and repeatability.
- [x] 5.3 Write `docs/data/churn-variaveis.md` with the exact feature definitions, leakage controls, positive counts, reference reconciliation, and proposed temporal split.
- [x] 5.4 Write the change summary and evaluate whether an ADR is warranted.
- [x] 5.5 Run `citi-code-review` and the separate read-only `codex review` against `origin/develop`. Record the findings in the OpenSpec design and summarize the outcome in the change summary.
- [x] 5.6 Prepare the DATA-06 and FRONT-10 handoffs for local review.
- [x] 5.7 Resolve the blocking local review findings, rerun affected gates, and prepare the handoffs for the eventual PR.

## 6. Review follow-up

- [x] 6.1 Update the local branch to `origin/develop` and measure pre-October ERP receivables and missing customer attributes in the validation snapshot.
- [x] 6.2 Record the pending manager decisions, the current-version limitation, the coverage policy, and output preflight in the OpenSpec design and supporting docs.
- [x] 6.3 Red: write PostgreSQL integration tests for the current September/October source policy and unresolved partial receivable runs, plus a regression test for a redirected output directory.
  - The focused path test reported `1 failed | 12 skipped (13)`. It found a created directory at the redirected destination.
  - `pnpm test:integration scripts/data/tests/churn-dataset.integration.test.ts` reported `2 failed | 2 passed (4)`. Both insufficient coverage scenarios returned exit code 0 instead of 1.
- [x] 6.4 Green: reject coverage with unresolved skipped receivables, revalidate the output path before creating directories, and pass the same regression tests.
  - The focused path test passed. The dataset test file reported `13 passed (13)`, and its PostgreSQL integration file reported `4 passed (4)`.
  - The CLI produced the same 1,548 rows byte for byte and kept the PRD results at 34 and 11.
- [x] 6.5 Refactor and consolidation: rerun the targeted tests, regenerate the CSV, and record the full gate results against the updated base.
  - Full validation on `24fe599` passed formatting, `pnpm verify` (976 unit and 3 architecture tests, 17 strict OpenSpec items), `pnpm build`, `pnpm test:coverage` (99.65% line coverage in the configured scope), and `pnpm test:integration` (108 tests in 11 files).
  - The targeted PostgreSQL suite passed all 4 tests after strengthening the Recife test to verify the cutoff dates in the CSV. Typechecking passed again. The real export matched Green byte for byte.
- [x] 6.6 Record the manager's approval to select titles by issue date and use current segment and state at every cutoff.

## 7. Approved source and customer feature changes

- [x] 7.1 SDD: audit spreadsheet titles issued from 2026-10-01 and list distinct customer segments. Update the specification with the approved rules.
- [x] 7.2 Red: update the unit and PostgreSQL tests for date-only title selection, October purchase grouping, current customer attributes, and status-like segments.
  - `pnpm test scripts/data/tests/build-churn-dataset.test.ts -t 'uses issue dates|uses current customer attributes|replaces the status segment'` reported `4 failed | 11 skipped (15)`. The October fixture returned two purchases instead of three. The updated segment and state returned null, and both status-like segments passed through as given.
  - `pnpm test:integration scripts/data/tests/churn-dataset.integration.test.ts -t 'without counting installments twice'` reported `1 failed | 3 skipped (4)`. The CLI returned an incomplete coverage error and exit code 1 for the valid observation range.
- [x] 7.3 Green: remove origin filtering, export current segment and state for every cutoff, and replace explicit inactive or blocked segments with `desconhecido`.
  - The same focused unit command reported `4 passed | 11 skipped (15)`. The same focused PostgreSQL command reported `1 passed | 3 skipped (4)`.
- [x] 7.4 Refactor: remove obsolete inputs, preserve the coverage and cutoff checks, and confirm the targeted tests remain green.
  - `pnpm test scripts/data/tests/build-churn-dataset.test.ts` reported `15 passed (15)` after removing the obsolete inputs.
- [x] 7.5 Consolidation: regenerate the dataset, reconcile the PRD counts and observed changes, update the feature guide and change summary, record the cross-task decision in ADR-0006, and rerun the applicable gates and local reviews.
  - The comparison found 84 rows with newly populated segment and state and identical values in the other columns. The final export had 1,548 rows, 81 positive labels, and PRD counts of 34 and 11. Repeating it produced identical bytes.

## 8. PRD coverage diagnostic

- [x] 8.1 SDD: specify partial-history reporting identified by the local review.
- [x] 8.2 Red: verify that the CLI identifies a late observation start when comparing the observed counts with the PRD.
  - `pnpm test scripts/data/tests/build-churn-dataset.test.ts -t 'reports a partial PRD comparison'` reported `1 failed | 15 skipped (16)` because the expected partial-history message was absent.
- [x] 8.3 Green and Refactor: print the scope of partial history while preserving the counts and CSV, and rerun the targeted and full gates.
  - The same focused command reported `1 passed | 15 skipped (16)`. The disposable database reported partial history from 2025-01-02 and the expected PRD counts of 34 and 11.
  - `pnpm verify` reported 979 unit tests, 3 architecture tests, and 17 strict OpenSpec items passing. `pnpm test:coverage` reported 979 tests passing and 99.65% line coverage in the configured scope. `pnpm test:integration` reported 108 passing tests.

## 9. Pull request review follow-up

- [x] 9.1 SDD: specify that the CSV writes revenue variation with two decimal places and keeps undefined variation blank.
- [x] 9.2 Red: add an export test for positive, negative, and undefined revenue variation.
  - `pnpm test scripts/data/tests/build-churn-dataset.test.ts -t 'exports revenue variation'` reported `1 failed | 16 skipped (17)` because the positive and negative percentages had extra decimal places.
- [x] 9.3 Green and Refactor: format the revenue percentage only at CSV serialization and keep the builder's arithmetic unchanged.
  - The same focused test reported `1 passed | 16 skipped (17)`. The full DATA-05 unit file reported `17 passed (17)`.
- [x] 9.4 Consolidation: confirm the final gates, reconcile the observed totals, and prepare the documentation fixes for the PR.
  - The GitHub Markdown renderer returned all three tables. A read-only query measured 516 stored ERP titles, with 513 available through 2026-12-02 and three issued the following day.
  - The regenerated CSV changed the formatting of 1,525 revenue percentages. All other columns, the 14 cutoffs, the 1,548 rows, and the PRD totals of 34 and 11 matched the previous export. Repeating the command produced identical bytes.
  - `pnpm format:check`, `pnpm verify` (980 unit tests, 3 architecture tests, and 17 OpenSpec items), `pnpm build`, `pnpm test:coverage` (99.65% line coverage), and `pnpm test:integration` (108 tests) passed locally.

## 10. Dataset review follow-up

- [x] 10.1 Audit paid receivables without a payment date and document decimal precision. The read-only query found zero paid receivables without a payment date in the disposable database.
- [x] 10.2 Specify segment whitespace handling and run the focused Red test. `pnpm test scripts/data/tests/build-churn-dataset.test.ts -t 'uses current customer attributes'` reported `1 failed | 16 skipped (17)` because the exported segment retained spaces.
- [x] 10.3 Trim segments before status matching and export. `pnpm test scripts/data/tests/build-churn-dataset.test.ts` reported `17 passed (17)`. The disposable validation export remained byte-identical at 1,548 rows across 14 cutoffs, with reference counts of 34 and 11.
- [x] 10.4 Verify the update. Formatting, `pnpm verify` (980 unit tests, 3 architecture tests, 17 OpenSpec items), `pnpm build`, `pnpm test:coverage` (99.65% line coverage), and the four focused PostgreSQL integration tests passed.

## DistriLux answers of 2026-12-08 (PM)

- [x] Question 18: the churn window is 180 days for construction companies and 90 for the other segments, from `src/shared/churn/churn-window.ts`, which the weekly calculation (S3T06) also uses; the PRD reconciliation keeps 90 days.
