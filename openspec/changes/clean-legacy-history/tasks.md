# Tasks

## 1. SDD

- [x] 1.1 Write the proposal, the `historical-data-load` spec delta, and the design, with the three decisions the task does not fix (blank rows, repeated clients, divergent duplicates in the count).
- [x] 1.2 Check the real files' status spellings, client code lengths, and text quantities without printing values, and record them in the design.
- [x] 1.3 Run `openspec validate clean-legacy-history --strict`.

## 2. Red

- [ ] 2.1 Add invented rows to `scripts/data/tests/spreadsheet-fixtures.ts` for every scenario of the spec (no real client data).
- [ ] 2.2 Developer writes `scripts/data/tests/clean-spreadsheets.test.ts`: each date form, the Excel serial number, and an unknown date; 12.000 → 1,200,000 cents, 1234.56 → 123,456 cents, `R$`, minus sign, and a value with words; statuses, unknown status, and outdated status; client codes, CNPJ, and installments; total line, `Estornado`, and a receivable from 2026-10-01; quantities, item without product, and the total in cents; equal and divergent duplicates and a repeated client; stable `linha`; and read = clean + discarded + pending.
- [ ] 2.3 Developer writes `scripts/data/tests/run-cleaning.test.ts`: missing `--input`, missing file, the summary per file, and no invented names, CNPJs, codes, or values in the output.
- [ ] 2.4 Run the tests and confirm that they fail for the expected reason.

## 3. Green

- [ ] 3.1 Implement the rule functions and `cleanSpreadsheets` in `scripts/data/clean-spreadsheets.ts`.
- [ ] 3.2 Implement `scripts/data/run-cleaning.ts` and add the `data:clean` package script.
- [ ] 3.3 Run the tests until they pass.

## 4. Refactor

- [ ] 4.1 Review names and duplication with `diagnose-spreadsheets.ts`, and confirm that no cell value is printed; run the tests again.

## 5. Consolidation

- [ ] 5.1 Run `pnpm data:clean` on the real files: every file's count closes, and the counts match the DATA-02 diagnosis.
- [ ] 5.2 Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm build`, and `openspec validate clean-legacy-history --strict`.
- [ ] 5.3 Write `docs/changes/clean-legacy-history.md` from the template, add it to `docs/changes/README.md`, and evaluate the ADR.
- [ ] 5.4 Open the pull request to `develop` with Gabriel as reviewer, by Wednesday 2026-12-02, so DATA-04 can start from this branch.
