# Tasks

## SDD

- [x] Read `sync-clients-and-products` (proposal, design, spec) and ADR-0003; base the branch `feat/titlesSync` on `feat/clientProductSync`.
- [x] Write the task with `citi-task-spec` and resolve its 10 pending decisions with the developer.
- [x] Write the proposal, the `erp-synchronization` and `erp-integration` deltas, and the design; run `openspec validate sync-receivables-and-run-records --strict`.

## Red

- [x] Developer writes `erp-client.test.ts` cases: the wait notification is called once per `429` wait with its seconds, not for `5xx` waits, and a read without it behaves as before.
- [x] Developer writes `sync-receivables.test.ts` cases (and updates the BACK-03 run record and status cases in `sync.test.ts`):
  - receivables:
    - full load;
    - incremental start;
    - installment forms;
    - origin `ERP`;
    - spreadsheet takeover;
    - `EM_ABERTO` to `PAGO`;
    - client not in the portal and invalid installment skipped (`PARCIAL`);
    - missing from a full load left unchanged;
    - incomplete full load `FALHA`;
    - second run writes nothing;
    - ERP down affects only receivables;
  - three rows per cycle and the lock;
  - report fields (mode, changed items, waits);
  - status over three types with `ultimaSincronizacaoOkPorTipo`.
- [x] Developer writes `sync-runs.test.ts` for the cycle texts: type, every result text, " em <tipo>", " · aguardou N s", "N lidos · M alterados", the mode deduced for rows without `modo`, and BACK-03 cycles.
- [x] Developer writes router tests for `GET /sync/registros` (200 with page and order, 400, 401, 403 for each other role) and the new status field.
- [x] Developer writes `sync.integration.test.ts` cases with PostgreSQL:
  - receivables full load and upsert by `numero + parcela`;
  - spreadsheet takeover;
  - `EM_ABERTO` to `PAGO`;
  - three rows per cycle;
  - the run list grouping and pagination, without `CARGA_HISTORICO` rows.
- [x] Run the tests and confirm that they fail for the expected reason. 2026-11-28: unit and router, 49 failed (11 `Not implemented`, the rest on assertions or 404 for the missing route); 2 new guards pass by design (no notification on 5xx; 401 on `/sync/registros`, because authentication covers the whole router). Integration, 4 failed (assertions: 2 rows instead of 3, report fields; `listCycles` not implemented).

## Green

- [x] Add the per-call `onRateLimitWait` option to the ERP client reads.
- [x] Implement the receivable handler, the generalized type handler, the three-row lock, the report, the run list, the cycle texts, and the status in the `sync` module.
- [x] Add the route, its Zod schemas, and its OpenAPI registration; regenerate `openapi.json`.
- [x] Run the tests until they pass. 2026-11-28: `pnpm verify` 362 tests passed; `pnpm test:integration` 29 passed. Express 5 does not let a middleware replace `request.query`, so the page is parsed in the handler, as in BACK-05; three BACK-03 tests now expect the reads' second argument (the wait notification).

## Refactor

- [x] Review names and duplication, and confirm that logs, details, and reports hold no ERP key, body, or personal data; run the tests again. 2026-11-28: `RESULT_SEVERITY` moved to `sync-runs.ts` (no runtime import cycle); `afterFullLoad` returns its log fields instead of a side table; 139 unit and router tests passed.

## Consolidation

- [x] Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm test:integration`, `pnpm test:container`, and `pnpm build`, and `openspec validate sync-receivables-and-run-records --strict`.
- [x] Write `docs/changes/sync-receivables-and-run-records.md` from the template and record the ADR evaluation.

## Follow-up

- [x] Add a test for a receivable failure midway through the full load (3 pages, `ErpIndisponivelError` on page 2): page 1 stays written, only the receivable run is `FALHA`, and the next run is still a full load. 2026-11-29: it passed on the existing behavior; `pnpm verify` 363 tests passed.
- [x] Type text as in the prototype ("Incremental · clientes, produtos, títulos", "Carga completa · clientes, produtos, títulos"; a mixed cycle keeps "Incremental · carga completa de <tipos>"): spec, proposal, and design updated first.
  - Red (2026-11-29): `sync-runs.test.ts` and `sync-receivables.test.ts`, 4 failed on the old texts ("Incremental", "Carga completa").
  - Green (2026-11-29): `typeText` names the cycle's types in order; the 92 sync unit and router tests passed. OpenAPI example updated and `openapi.json` regenerated.
- [x] Real cause of an unavailable ERP: the specs (`erp-integration` "Cause of an unavailable ERP"; `erp-synchronization` result texts), the proposal, and the design were updated first.
  - Red (2026-11-29): `erp-client.test.ts`, 9 failed (no `causa` yet; the Problem Details guard passes by design). `sync-runs.test.ts` and `sync-receivables.test.ts`, 8 failed. The "(503)" case and the row without a cause pass, because the old text already matched them; the "(502)" case proves the status comes from the cause.
  - Green (2026-11-29): `causa` is set where the error is thrown (last attempt's `5xx` or no answer, `401`/`403`, non-JSON or schema mismatch); `safeDetail` appends it; `causeOf` turns it into the texts. 160 sync and ERP unit tests passed.
- [x] Gates after both fixes (2026-11-29): `pnpm format:check` passed; `pnpm verify` 383 tests passed, `openspec validate --all --strict` 7/7; `pnpm test:coverage` 383 passed, `src/shared` 99.58% statements and 94.57% branches; `pnpm test:integration` 29 passed; `pnpm build` passed.
