# Tasks

## SDD

- [x] Read `sync-clients-and-products` (proposal, design, spec) and ADR-0003; base the branch `feat/titlesSync` on `feat/clientProductSync`.
- [x] Write the task with `citi-task-spec` and resolve its 10 pending decisions with the developer.
- [x] Write the proposal, the `erp-synchronization` and `erp-integration` deltas, and the design; run `openspec validate sync-receivables-and-run-records --strict`.

## Red

- [ ] Developer writes `erp-client.service.test.ts` cases: the wait notification is called once per `429` wait with its seconds, not for `5xx` waits, and a read without it behaves as before.
- [ ] Developer writes `sync.test.ts` cases:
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
- [ ] Developer writes unit tests for the cycle texts: type, every result text, " em <tipo>", " · aguardou N s", "N lidos · M alterados", the mode deduced for rows without `modo`, and BACK-03 cycles.
- [ ] Developer writes router tests for `GET /sync/registros` (200 with page and order, 400, 401, 403 for each other role) and the new status field.
- [ ] Developer writes `sync.integration.test.ts` cases with PostgreSQL:
  - receivables full load and upsert by `numero + parcela`;
  - spreadsheet takeover;
  - `EM_ABERTO` to `PAGO`;
  - three rows per cycle;
  - the run list grouping and pagination, without `CARGA_HISTORICO` rows.
- [ ] Run the tests and confirm that they fail for the expected reason.

## Green

- [ ] Add the per-call `onRateLimitWait` option to the ERP client reads.
- [ ] Implement the receivable handler, the generalized type handler, the three-row lock, the report, the run list, the cycle texts, and the status in the `sync` module.
- [ ] Add the route, its Zod schemas, and its OpenAPI registration; regenerate `openapi.json`.
- [ ] Run the tests until they pass.

## Refactor

- [ ] Review names and duplication, and confirm that logs, details, and reports hold no ERP key, body, or personal data; run the tests again.

## Consolidation

- [ ] Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm test:integration`, `pnpm test:container`, and `pnpm build`, and `openspec validate sync-receivables-and-run-records --strict`.
- [ ] Write `docs/changes/sync-receivables-and-run-records.md` from the template and record the ADR evaluation.
