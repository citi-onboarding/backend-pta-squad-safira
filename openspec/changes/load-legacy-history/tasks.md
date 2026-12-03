## 1. SDD

- [x] 1.1 Audit DATA-04 against the PRD, DATA-03 outputs, ERP order lookup, and the existing history models.
- [x] 1.2 Confirm how to count matched customer-sheet rows and obtain the authoritative version of divergent order items.
- [x] 1.3 Validate the completed planning artifacts with `pnpm exec openspec validate load-legacy-history --strict`.

## 2. Red

- [x] 2.1 Developer writes `scripts/data/tests/match-with-erp.test.ts` with invented source rows for safe client identification, product codes, units, median thresholds, ERP precedence, and divergent records.
- [x] 2.2 Developer writes `scripts/data/tests/load-history.integration.test.ts` with PostgreSQL Testcontainers coverage for guarded writes, cancelled orders, re-execution, and row-level reconciliation. Add the scripts pattern to the integration test configuration.
- [x] 2.3 Developer writes command tests for invalid input, counts-only output, and safe failure messages.
- [x] 2.4 Run the narrow tests first and capture the expected failures.

## 3. Green

- [x] 3.1 Implement the matching rules with injected reference data and the existing ERP order lookup.
- [x] 3.2 Implement batched idempotent writes, ERP precedence during writes, and the private run report.
- [x] 3.3 Wire `run-load.ts` and the `data:load` package script to the reader, cleaner, ERP client, and shared database factory.
- [x] 3.4 Rerun the Red tests and capture the passing output.

## 4. Refactor

- [x] 4.1 Review reuse, batch boundaries, and redaction; rerun the focused tests after any structural changes.

## 5. Consolidation

- [x] 5.1 Run `pnpm format:check`, `pnpm verify`, `pnpm build`, `pnpm test:coverage`, and `pnpm test:integration`; capture their results and strict OpenSpec validation.
- [x] 5.2 Run the command twice on the real files with synchronized ERP data in the designated validation database and confirm balanced file totals and stable row counts.
- [x] 5.3 Write the change summary and evaluate the ADR criteria.

Add the DATA-04 entry to the change index after its merge into develop.

## 6. Review follow-up

- [x] 6.1 SDD: Specify the pending outcome for orders and receivables that refer to a legacy code with conflicting CNPJs.
- [x] 6.2 Red: Add a regression test for orders and receivables in both customer-row orders and confirm the expected assertion failures.
- [x] 6.3 Green: Preserve the full valid customer lookup evidence for alias matching and rerun the focused tests.
- [x] 6.4 Refactor: Review the customer matching and its use of cleaning results, then rerun the focused tests.
- [x] 6.5 Consolidation: Run verification, repeat the real-file load, and record the results.
- [x] 6.6 Prepare a standalone review document with the local diff and verification evidence.
