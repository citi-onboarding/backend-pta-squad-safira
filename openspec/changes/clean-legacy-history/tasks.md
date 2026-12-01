# Tasks

## 1. SDD

- [x] 1.1 Write the proposal, the `historical-data-load` spec delta, and the design, with the three decisions the task does not fix (blank rows, repeated clients, divergent duplicates in the count).
- [x] 1.2 Check the real files' status spellings, client code lengths, and text quantities without printing values, and record them in the design.
- [x] 1.3 Run `openspec validate clean-legacy-history --strict`.

## 2. Red

- [x] 2.1 Add invented rows to `scripts/data/tests/spreadsheet-fixtures.ts` for every scenario of the spec (no real client data).
- [x] 2.2 Developer writes `scripts/data/tests/clean-spreadsheets.test.ts`: each date form, the Excel serial number, and an unknown date; 12.000 → 1,200,000 cents, 1234.56 → 123,456 cents, `R$`, minus sign, and a value with words; statuses, unknown status, and outdated status; client codes, CNPJ, and installments; total line, `Estornado`, and a receivable from 2026-10-01; quantities, item without product, and the total in cents; equal and divergent duplicates and a repeated client; stable `linha`; and read = clean + discarded + pending.
- [x] 2.3 Developer writes `scripts/data/tests/run-cleaning.test.ts`: missing `--input`, missing file, the summary per file, and no invented names, CNPJs, codes, or values in the output.
- [x] 2.4 Run the tests and confirm that they fail for the expected reason.

## 3. Green

- [x] 3.1 Implement the rule functions and `cleanSpreadsheets` in `scripts/data/clean-spreadsheets.ts`.
- [x] 3.2 Implement `scripts/data/run-cleaning.ts` and add the `data:clean` package script.
- [x] 3.3 Run the tests until they pass.

## 4. Refactor

- [x] 4.1 Review names and duplication with `diagnose-spreadsheets.ts`, and confirm that no cell value is printed; run the tests again.

## 5. Consolidation

- [x] 5.1 Run `pnpm data:clean` on the real files: every file's count closes, and the counts match the DATA-02 diagnosis.
- [x] 5.2 Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm build`, and `openspec validate clean-legacy-history --strict`.
- [x] 5.3 Write `docs/changes/clean-legacy-history.md` from the template, add it to `docs/changes/README.md`, and evaluate the ADR.
- [x] 5.4 Open the pull request to `develop` with Gabriel as reviewer, by Wednesday 2026-12-02, so DATA-04 can start from this branch.

## 6. Review (Gabriel's suggestions)

- [x] 6.1 SDD: add the requirement "Same files, same result" and the scenario "Code with another letter" to the spec, and record both in the design.
- [x] 6.2 Red: a test that runs `cleanSpreadsheets` twice on rows of all three files and compares the whole `CleanResult` and the input rows; tests for `x12` in the three files. Confirm that the code tests fail for the expected reason.
- [x] 6.3 Green: accept only `C` in `normalizeClientCode`, and send a code-shaped `Cliente` with another letter to the pending list in the orders file.
- [x] 6.4 Consolidation: run `pnpm verify` and `pnpm data:clean` on the real files and confirm that the counts did not change (120/7/3, 14,969/27/363, 7,964/349/0); update `docs/changes/clean-legacy-history.md`.

## 7. Review (squad manager's adjustments, 2026-12-01)

- [x] 7.1 SDD: in the spec and the design, keep `duplicataDe` and the original cells in a "divergent duplicate" discard, accept the minus sign after `R$`, and split the money pending reasons into "missing value", "value written with words", and "unreadable value".
- [x] 7.2 Red: tests for the divergent receivable discard with `duplicataDe` and cells, an equal duplicate without them, `R$ -100`, an empty value, and `1.2345`. Confirm that they fail for the expected reason.
- [x] 7.3 Green: implement the `Descarte` fields for divergent duplicates and the new money rules in `scripts/data/clean-spreadsheets.ts`.
- [ ] 7.4 Consolidation: run the gates and `pnpm data:clean` on the real files (the counts must not change; 9 divergent receivables), confirm that the summary still shows counts only, update `docs/changes/clean-legacy-history.md`, and update the pull request body with the current test counts.
