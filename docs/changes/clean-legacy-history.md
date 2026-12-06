---
change_id: clean-legacy-history
date: 2026-11-30
status: in-progress
owners: [Beatriz Holanda]
tags: [data, historical-load, data-03]
related_adrs: []
openspec_change: openspec/changes/clean-legacy-history/
---

# Cleaning and deduplication of the legacy history (DATA-03)

## Objective

Apply the cleaning rules of the DATA-02 diagnosis, confirmed by the squad manager on 2026-11-30, that do not depend on the ERP, so DATA-04 can link the history to the ERP and load it (F11, US-011 criteria 1, 2, 5, and 7, RN-13, RN-16).

## Change made

- `scripts/data/clean-spreadsheets.ts` has one pure function per rule (`parseDate`, `parseMoney`, `receivableStatus`, `orderCancelled`, `normalizeClientCode`, `normalizeCnpj`, `installmentNumber`, `parseQuantity`) and `cleanSpreadsheets(sheets)`, which returns a `CleanResult` (`clientes`, `pedidos`, `titulos`, `correcoes`, `descartes`, `pendencias`) for DATA-04 to import. `summarizeCleaning` turns it into counts per file.
- Each row ends in exactly one place: clean (with or without corrections), discarded, or pending. Discards (total line, `Estornado`, receivables issued from 2026-10-01, duplicates) and pending rows record the file, the original row number, and the reason; pending rows keep their original cells in memory only.
- Duplicates are removed by key after cleaning: a client by normalized code or 14-digit CNPJ, an order item by order number and product, and a receivable by `id_titulo` and installment. The first row is kept and marked `divergente` when a copy differs in quantity, price, or value.
- Money is converted to integer cents with integer arithmetic, never through a float; the item total is quantity times unit price, because the `Total` column is a formula without a saved value.
- `scripts/data/run-cleaning.ts` is the `pnpm data:clean` command. It prints counts only and fails with exit code 1 when a file's count does not close.
- Refactor: the row classification (blank, total, or content) moved to `read-spreadsheets.ts` as `rowKind`, shared by the diagnosis and the cleaning, so their counts cannot drift apart.
- Pull request review (Gabriel): only `C` is accepted as the client code letter, so a typo such as `x12` goes to the pending list with the reason "invalid client code" here instead of reaching DATA-04 (in the orders file it is no longer kept as a client name); and a test runs `cleanSpreadsheets` twice on rows of all three files and checks that the whole `CleanResult` is the same and that the input rows are unchanged.
- Pull request review (squad manager, 2026-12-01): a copy discarded as "divergent duplicate" now carries `duplicataDe` (file and row of the kept row) and its original cells, in memory only, so DATA-04 still has both versions when the record is not in the ERP (9 receivables in the real files). `Descarte` became a union of `DescarteSimples` and `DescarteDivergente`, so the type requires both fields on every divergent copy. A value that cannot be read now goes to the pending list with the reason that says why: "missing value", "value written with words", or "unreadable value" (before, all three were reported as "value written with words"); and the minus sign is also accepted after `R$` (`R$ -100` is -10,000 cents).
- The spreadsheet diagnosis change (`diagnose-legacy-spreadsheets`) was closed in this branch with the squad manager's confirmation and archived; this change adds its requirements to the `historical-data-load` spec.

## Resulting behavior

- `pnpm data:clean -- --input "<folder>"` reads the three files without changing them, writes nothing to the database or to files, and prints per file the rows read, blank rows skipped, clean, corrected, discarded, and pending, with counts by problem type.
- Without `--input`, or with a missing file or column, the command stops with exit code 1 and a message naming what is missing.
- On the real files (2026-11-30, and the same on 2026-12-01 after the squad manager's review):

| File                                 | Read   | Blank skipped | Clean  | Corrected | Discarded                                                             | Pending                         |
| ------------------------------------ | ------ | ------------- | ------ | --------- | --------------------------------------------------------------------- | ------------------------------- |
| `Clientes - Comercial.xlsx`          | 130    | 9             | 120    | 46        | 7 (6 duplicates, 1 total line)                                        | 3 (client without code or CNPJ) |
| `Pedidos 2025-2026 - Comercial.xlsx` | 15,359 | 0             | 14,969 | 1,429     | 27 duplicates                                                         | 363 (item without product)      |
| `titulos.csv`                        | 8,313  | 0             | 7,964  | 7,964     | 349 (296 from the ERP period, 38 duplicates, 9 divergent, 6 reversed) | 0                               |

- The counts match the DATA-02 diagnosis: 129 client content rows plus the total line (the task counts it as read), 6 repeated clients, 27 repeated order items, 363 items without a product, 6 `Estornado`, and 296 receivables from 2026-10-01. Receivable duplicates are 47 instead of 53, and outdated statuses 359 instead of 362, because some of those rows are discarded first as `Estornado` or as ERP-period receivables and never reach the comparison. Every receivable counts as corrected because its value is written with a decimal comma or a dot.

## Impact

- Database, API, and `openapi.json`: none. Nothing is written to the database (DATA-04).
- `src/` is unchanged; the command lives in `scripts/data/` and imports nothing from `src/modules`.
- `diagnose-spreadsheets.ts` now imports `rowKind` from `read-spreadsheets.ts`; its behavior and tests are unchanged.
- Privacy: the real spreadsheets stay outside the repository. The terminal shows counts only, and a test checks that invented names, CNPJs, codes, and values never appear in the output.
- Dependencies: none new.
- DATA-04 depends on this branch: it links clients written by name, checks quantity units and quantities 20 times above the product's median, takes the ERP status of receivables that exist in the ERP, resolves divergent duplicates and receivables without a client, and writes to the database.

## Validations executed

Run on 2026-11-30 on branch `feat/historyCleaning`:

- Red: `pnpm exec vitest run scripts/data/tests/clean-spreadsheets.test.ts scripts/data/tests/run-cleaning.test.ts` failed because `../clean-spreadsheets.js` and `../run-cleaning.js` did not exist (commit `543673c`).
- Green and Refactor: `pnpm exec vitest run scripts/data`: 6 test files, 109 tests passed (44 new).
- `pnpm format:check`: all files use Prettier code style.
- `pnpm verify` (typecheck, lint, tests, architecture, `openspec validate --all --strict`, OpenAPI check, skills check): passed; 52 test files, 709 tests; OpenSpec 12 passed, 0 failed.
- `pnpm test:coverage`: passed (the repository threshold covers `src/shared`). The new scripts measured separately: `clean-spreadsheets.ts` 96.9% statements, 90.97% branches, 100% functions, 98.94% lines; `run-cleaning.ts` 84.21% statements, 81.81% branches, 81.81% functions, 83.33% lines. The uncovered lines are the direct-run entry point, the rethrow of unexpected errors, and the message for a count that does not close, which the rules never produce on valid input.
- `pnpm build`: passed.
- `openspec validate clean-legacy-history --strict`: valid.
- `pnpm data:clean` on the real files: every file's count closes; the SHA-256 of the three files was the same before and after the run.
- `pnpm test:integration`: not applicable, because no database behavior changed.

After the pull request review (Gabriel), on 2026-11-30:

- Red: `pnpm exec vitest run scripts/data/tests/clean-spreadsheets.test.ts`: 2 failed for the expected reason (`x12` became `X0012`, and the client with `x12` was clean), 42 passed; the new test that runs the cleaning twice passed already, because the cleaning had no state, and now proves it (commit `5dd3fdd`).
- Green: `pnpm exec vitest run scripts/data`: 6 test files, 113 tests passed.
- `pnpm verify`: passed; 52 test files, 713 tests; OpenSpec 12 passed, 0 failed. `pnpm format:check` and the build type check passed.
- `pnpm data:clean` on the real files: the same counts as before (120/7/3, 14,969/27/363, 7,964/349/0), because every code-shaped value in the real files starts with `C`; the SHA-256 of the three files was the same before and after the run.

After the squad manager's pull request review, on 2026-12-01:

- Red: `pnpm exec vitest run scripts/data/tests/clean-spreadsheets.test.ts`: 6 failed for the expected reason (`R$ -100` returned null, empty and unreadable values were reported as "value written with words", and the divergent copies had only file, row, and reason), 45 passed; the test for an equal duplicate passed already and guards that only divergent copies keep their cells.
- Green: `pnpm exec vitest run scripts/data`: 6 test files, 120 tests passed (commit `c0de6fa`).
- Refactor: not needed; the new rules are two small functions (`moneyText` and `moneyPendingReason`) and the change in `removeDuplicates`.
- `pnpm format:check`: all files use Prettier code style.
- `pnpm verify`: passed; 52 test files, 720 tests; OpenSpec 12 passed, 0 failed.
- `pnpm test:coverage`: 720 tests passed. `clean-spreadsheets.ts` measured separately: 97.94% statements, 92.22% branches, 100% functions, 99.33% lines.
- `pnpm build`: passed.
- `openspec validate clean-legacy-history --strict`: valid.
- `pnpm data:clean` on the real files: the same counts as before (120/7/3, 14,969/27/363, 7,964/349/0), with 9 "divergent duplicate" receivables; the summary still shows counts only, and 0 rows have the new money reasons.

## Related artifacts

- Proposal: `openspec/changes/clean-legacy-history/proposal.md`
- Specification: `openspec/changes/clean-legacy-history/specs/historical-data-load/spec.md`
- Design: `openspec/changes/clean-legacy-history/design.md`
- Tasks: `openspec/changes/clean-legacy-history/tasks.md`
- Diagnosis it applies: `docs/data/diagnostico-planilhas.md` and `docs/changes/diagnose-legacy-spreadsheets.md`
- ADR: Not applicable. A local command with reversible rules and no cross-cutting or hard-to-reverse decision.

## Usage

1. Extract the three spreadsheets from the project's Drive folder to a folder outside the repository, without opening them in Excel.
2. Run `pnpm data:clean -- --input "<that folder>"` and check that every file's count closes.
3. In code (DATA-04), import `cleanSpreadsheets` from `scripts/data/clean-spreadsheets.ts` and use the `CleanResult`; never print or save `pendencias[].celulas` or the `celulas` of a "divergent duplicate" discard. For a divergent record not in the ERP, the kept row is `duplicataDe` and the other version is in the discard's `celulas`.

## Implementation notes

- Decisions the task does not fix, taking the safest option (see the design): blank rows are not counted as read; two clients are the same when they share the normalized code or the CNPJ; in a divergent duplicate, the kept row counts as clean and the other copies as discarded, each with `duplicataDe` and its original cells.
- A receivable with a payment date becomes `PAGO` here; DATA-04 replaces it with the ERP status when the receivable exists in the ERP. `VENCIDO` and `EM_ABERTO` are kept as written, so the result does not change from day to day.
- Client codes are padded to 4 digits, the length of every code in the real files, and must start with `C`, the letter of every code in the real files.
