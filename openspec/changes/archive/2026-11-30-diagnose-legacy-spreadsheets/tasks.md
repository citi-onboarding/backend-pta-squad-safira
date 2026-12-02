# Tasks

## SDD

- [x] Write the proposal, the `historical-data-load` spec, and the design; inspect the three files' structure without printing cell values.
- [x] Add `exceljs@4.4.0` with `--save-exact` and record the audit finding in the design.
- [x] Confirm the provisional file paths, the `tests/` folder, and the volume difference with the squad manager: confirmed on 2026-11-30 in task DATA-03. The proposed cleaning rules are accepted; the real volumes are the reference (129 clients, 15,359 order items in 4,814 orders, and 8,313 receivables; the task numbers were estimates); the file paths of the task tree and the `scripts/data/tests/` folder stay.

## Red

- [x] Developer writes `read-spreadsheets.test.ts`: header found below title rows, missing column, missing file, the three files read without being changed, and `;`-separated CSV.
- [x] Developer writes `diagnose-spreadsheets.test.ts`: profile counts, distinct orders, each of the ten problems found and not found, receivables from 2026-10-01, and the column match table.
- [x] Developer writes `render-diagnosis.test.ts`: one rule per problem found, "not found" for the others, masked CNPJs, and no names, contacts, or phones.
- [x] Developer writes `run-diagnosis.test.ts`: missing `--input`, and two runs producing byte-identical documents.
- [x] Run the tests and confirm that they fail for the expected reason.

## Green

- [x] Implement `read-spreadsheets.ts`, `diagnose-spreadsheets.ts`, `render-diagnosis.ts`, and `run-diagnosis.ts`.
- [x] Add the `data:diagnose` package script.
- [x] Run the tests until they pass.

## Refactor

- [x] Review names and duplication, and confirm that no cell value is logged; run the tests again.

## Consolidation

- [x] Run `pnpm data:diagnose` on the real files twice and confirm byte-identical output; commit `docs/data/diagnostico-planilhas.md`.
- [x] Check the generated document for personal data before committing it.
- [x] Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, and `pnpm build`, and `openspec validate diagnose-legacy-spreadsheets --strict`.
- [x] Write `docs/changes/diagnose-legacy-spreadsheets.md` from the template and evaluate the ADR.
- [x] Open the pull request to `develop`, noting the dependency review and the provisional decisions.

## Review of the first diagnosis

- [x] Specify four more problems found in the real files (status written in different ways, salespeople identified by name, missing required values, CNPJ in different formats), the volume comparison with the task, and the conversion column of the ERP match.
- [x] Red: developer writes the failing tests for each new scenario and runs them.
- [x] Green: implement the detections, rules, volume note, and conversion column; regenerate the document and check it for personal data.
- [x] Refactor and run all gates again.

## Second review of the diagnosis

- [x] Specify the clients' `Situação` in the status check, status values outside the portal, the honest volume comparison, and the installment conversion.
- [x] Red: developer writes the failing tests, including privacy and volume checks on the generated document.
- [x] Green: implement, regenerate the document twice, and check it for personal data.
- [x] Refactor and run all gates again.

## Third review of the diagnosis

- [x] Rebase onto `develop`, where DATA-01 (#11) and BACK-02 (#12) are merged.
- [x] Specify duplicates by record key, quantities far above the product's median, values written with a dot, client codes out of pattern, the clients file as lookup only (PRD 7.7), and the column match with the merged DATA-01 schema.
- [x] Red: developer writes the failing tests (16 failed for the expected reason).
- [x] Green: implement, regenerate the document twice, and check it for personal data.
- [x] Refactor and run all gates again.

## Dependency placement

- [x] Move `exceljs@4.4.0` to `devDependencies` (`pnpm add -D exceljs@4.4.0 --save-exact`), as the squad manager asked, and record the decision in the design and the change summary.
- [x] Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, and `pnpm build`.
- [x] Run `pnpm test:container` on a machine where it passes: on the developer's Windows machine, the host request to `127.0.0.1:3001/health/ready` did not answer (Docker Desktop port relay). In review, it passed on Linux, and `exceljs` was absent from the production image.
