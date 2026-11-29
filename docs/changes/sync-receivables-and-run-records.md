---
change_id: sync-receivables-and-run-records
date: 2026-11-28
status: shipped
owners: [Gabriel Freitas de Albuquerque]
tags: [erp, sync, receivables, back-04]
related_adrs: [ADR-0003]
openspec_change: openspec/changes/archive/2026-11-29-sync-receivables-and-run-records/
---

# Receivable synchronization and ERP sync run records (BACK-04)

## Objective

Bring the ERP receivables (títulos) into the portal in the same hourly cycle as clients and products, so that open, overdue, and paid receivables match the ERP (RN-09, RN-17). Record what each run changed and whether it waited for the ERP usage limit, and let administrators see the cycles (PRD 4.2, prototype).

## Change made

- `src/shared/erp/erp-client.service.ts`: `listClientes`, `listProdutos`, and `listTitulos` take an optional second argument, `{ onRateLimitWait }`. It is called with the seconds before each `429` wait, and never for `5xx` or timeout waits. Without it, reads are unchanged.
- `ErpIndisponivelError` gains an optional, safe `causa`: `INDISPONIVEL` with the `5xx` of the last attempt, `SEM_RESPOSTA` (timeout or network), `CHAVE_RECUSADA` (`401`/`403`), or `RESPOSTA_INVALIDA` (not JSON, or outside the contract). It is not part of the Problem Details, so the portal still answers `503` exactly as before.
- `src/modules/sync/sync.service.ts` runs the cycle:
  - **Generalized type handler:** the per-type handler (`TypeHandler`) takes a key, a `prepare` step, and an `afterFullLoad` step, so clients, products, and receivables share the full load, the incremental start, the per-page write, and the data-error fallback. The receivable handler comes from `sync-titulos.service.ts`.
  - **Run report:** each run records its mode, its changed items, and its `429` waits (boolean and total seconds).
  - **Status:** it covers three types and returns each type's last successful end.
  - **Run list:** `listRuns` returns a page of cycles.
  - **Safe detail:** an `ErpRecusouError` detail also names the status the ERP answered, and an `ErpIndisponivelError` detail names its cause ("ErpIndisponivelError (status 503, ERP status 502)", "ErpIndisponivelError (status 503, cause CHAVE_RECUSADA)").
- `src/modules/sync/sync-titulos.service.ts` (new, as the task asks) holds what only receivables need: `titulosHandler`, `prepareTitulos`, `toTituloData`, `parseParcela`, `tituloKey`, and the `TituloKey`/`TituloData` types.
  - **Receivables:**
    - written by `numero + parcela`, with the installment read from "1/3", "01/03", or "1 de 3";
    - `numero` and `pedidoErp` stored as text, `origem` `ERP`;
    - the client found by its ERP code;
    - a receivable with no client in the portal, or with an invalid installment, is skipped and the run ends `PARCIAL`;
    - after a complete full load, receivables missing from it are only counted in the log.
- `src/modules/sync/sync-runs.ts`: `describeCycle` builds each cycle's type text, worst result (enum and text), and "N lidos · M alterados" from the stored rows. It reads the cause from the fixed prefixes of `detalhe`, so BACK-03 rows are described too. `RESULT_SEVERITY` lives here.
- `src/modules/sync/sync.repository.ts`:
  - `startRun` opens three `EM_ANDAMENTO` rows with the same start;
  - `finishRun` writes the full report;
  - new receivable reads and writes: by key, upsert on `numero_parcela`, and counting keys not read;
  - `listCycles` groups the `SINCRONIZACAO_*` rows by start, pages them newest first, and returns each type's first `SUCESSO` start so the mode of BACK-03 rows can be deduced.
  - The run records stay in this repository, not in a separate `sync-run.repository.ts`: the lock and the three `EM_ANDAMENTO` rows are opened in one transaction (design, "Files compared with the task").
- `src/modules/sync/sync.router.ts` and `sync.openapi.ts` (both from BACK-03, changed) and `sync.schemas.ts`:
  - `GET /sync/registros` (`ADMINISTRADOR`) with `pagina` (default 1), 20 cycles per page;
  - `ultimaSincronizacaoOkPorTipo` in `GET /sync/status`;
  - `openapi.json` regenerated.

## Resulting behavior

- Each hourly cycle runs clients, products, and then receivables. Each type has its own row and guard, so an ERP failure on receivables does not affect the other two.
- The first cycle after deployment is a full load for receivables (about 14 pages) and incremental for clients and products. A spreadsheet receivable with the same `numero + parcela` becomes the ERP receivable, without a duplicate.
- A receivable paid in the ERP becomes `PAGO`, with its payment date, in the next cycle, and no longer counts as open.
- `GET /sync/registros` returns `{ itens, total, pagina, tamanhoPagina: 20 }`.
  - Each item has `iniciouEm`, `tipo` ("Incremental · clientes, produtos, títulos", "Carga completa · clientes, produtos, títulos", or "Incremental · carga completa de títulos", as in the prototype; a BACK-03 cycle names only its two types), `resultado` (enum), `resultadoTexto` (for example "OK", "Limite de uso atingido (429) · aguardou 60 s e continuou", "Falhou · ERP fora do ar (502) em títulos", "Falhou · ERP fora do ar (sem resposta)", "Falhou · ERP recusou a chave de acesso", or "Falhou · resposta do ERP fora do formato esperado"; a BACK-03 row without the cause shows "Falhou · ERP fora do ar"), and `detalhe`.
  - It answers 400 for an invalid page, 401 without a session, and 403 for other roles.
  - History loads and on-demand syncs are not listed.
- `GET /sync/status` keeps `ultimaSincronizacaoOk` and `ultimoResultado`, now over three types, and adds `ultimaSincronizacaoOkPorTipo`. `ultimaSincronizacaoOk` and `ultimaSincronizacaoOkPorTipo` count complete runs (`SUCESSO` or `PARCIAL`); `ultimaSincronizacaoOk` is `null` until receivables first complete, a few minutes after start-up.
- A `PARCIAL` receivable run moves the receivable start when the client run of its cycle read every page too. A receivable that can never be linked stays in the report and no longer turns every cycle into a full load; one skipped because its cycle's client run failed is read again until a client run is complete.
- Receivable dates must be an ERP day or a date-time with an offset (otherwise "resposta do ERP fora do formato esperado"); the day the ERP wrote is stored.
- A failed run records its cause as fields in `relatorio.falha`; the run list reads them and names every type with the worst result ("Falhou · ERP fora do ar (503) em clientes; ERP recusou a chave de acesso em produtos").

## Impact

- **API:** one new route; the status response gains a field, and its existing fields keep their names and types.
- **Database:** no migration. The report lives in `RegistroSincronizacao.relatorio` (JSON).
- **ERP usage:** a full load with receivables is about 19 reads, against 20 per window of at most 60 s. A `429` is waited out by the ERP client, as before, and now recorded and shown.
- **Security:** the run list is for administrators only. Reports hold receivable keys ("<numero> <parcela>") and reasons, and no personal data. Logs hold counts only. Details never hold the ERP key or bodies.
- **OpenSpec:** this change modifies requirements introduced by `integrate-distrilux-erp` and `sync-clients-and-products`, so it must be archived after them.

## Validations executed

- `pnpm format:check` (2026-11-29): passed.
- `pnpm verify` (2026-11-29):
  - 29 test files, 383 tests passed;
  - typecheck and lint clean;
  - `openspec validate --all --strict` 7/7;
  - OpenAPI and skills checks passed.
- `pnpm test:coverage` (2026-11-29): 383 tests passed. Coverage is measured for `src/shared` only (`vitest.config.ts`): 99.58% statements, 94.57% branches, 100% functions, 100% lines.
- `pnpm test:integration` (2026-11-29): 4 files, 29 tests passed with PostgreSQL.
- `pnpm test:container` (2026-11-29): "Production container smoke test passed." (the image built and the 1 migration was applied).
- `pnpm build` (2026-11-29): passed.
- After moving receivables to `sync-titulos.service.ts` (2026-11-29, no behavior change): `pnpm format:check` passed; `pnpm verify` 29 files, 383 tests passed, typecheck, lint, and checks clean; `pnpm test:integration` 4 files, 29 tests passed; `pnpm build` passed.
- After the review fixes (2026-11-29): `pnpm format:check` passed; `pnpm verify` 29 files, 411 tests passed; `pnpm test:coverage` 411 passed; `pnpm build` passed; `pnpm test:integration` 4 files, 34 tests passed.
- `openspec validate sync-receivables-and-run-records --strict`: valid.
- Red, Green, and Refactor evidence is in `openspec/changes/archive/2026-11-29-sync-receivables-and-run-records/tasks.md`.

## Related artifacts

- Proposal: `openspec/changes/archive/2026-11-29-sync-receivables-and-run-records/proposal.md`
- Design: `openspec/changes/archive/2026-11-29-sync-receivables-and-run-records/design.md`
- Specs: `openspec/changes/archive/2026-11-29-sync-receivables-and-run-records/specs/erp-synchronization/spec.md`, `openspec/changes/archive/2026-11-29-sync-receivables-and-run-records/specs/erp-integration/spec.md`
- Tasks: `openspec/changes/archive/2026-11-29-sync-receivables-and-run-records/tasks.md`
- ADR: ADR-0003 (unchanged; this change follows its rules for a new sync type)
- Previous change: `docs/changes/sync-clients-and-products.md` (BACK-03)

## Usage

- Administrators: `GET /sync/registros?pagina=1` with a session.
- Anyone signed in: `GET /sync/status`.
- The cycle runs on start-up and every hour (BACK-03). Receivables need no configuration.

## Implementation notes

- **ADR evaluation:** none needed. ADR-0003 already says a new sync type takes the same advisory lock and its own `EM_ANDAMENTO` row, and that a run that cannot finish is never `SUCESSO`; this change keeps both. The per-call wait notification is local to the ERP client's read API (ADR-0001 unchanged).
- **On-demand syncs** still write no run row (BACK-03 decision 6). The prototype's "Sob demanda" rows are deferred to the salesperson's "Atualizar do ERP" task, which will record them with a mark that the incremental start ignores (design).
- **Express 5** does not let a middleware replace `request.query`, so the page is parsed in the handler, as in BACK-05.
- **Full-load completeness check for receivables:** distinct keys must equal the ERP's total, with the total unchanged between pages. The "at least one item" rule does not apply, because receivables make nothing inactive.
- **Joining several full-load types** in the type text uses " e " ("carga completa de produtos e títulos").
- **Wait seconds** are rounded up per type. A wait without `Retry-After` (backoff) counts its real delay.
