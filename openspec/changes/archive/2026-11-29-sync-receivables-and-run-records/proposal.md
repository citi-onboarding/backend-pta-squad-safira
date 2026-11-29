## Why

The portal has no receivables (títulos) until it copies them from the DistriLux ERP, so nothing that depends on open, overdue, or paid receivables (credit, overdue alerts, the client page) can rely on current data (PRD 7.2, RN-09, RN-17). Administrators also have no way to see what each hourly synchronization did: BACK-03 records each run, but not how many items changed nor whether it waited for the ERP usage limit, and no route shows the runs (PRD 4.2, prototype). Task BACK-04.

## What Changes

- Synchronize receivables in the same hourly cycle as clients and products, after them. They are written by upsert on `numero + parcela` with `origem` `ERP`, using the same incremental start and full load as BACK-03. `parcela` is the number before "/" or "de" ("1/3", "01/03", "1 de 3" → 1). `numero` and `pedidoErp` are stored as text, amounts in cents, and the ERP dates and update time as sent. Each receivable's client is found by its ERP code.
- A receivable whose client is not in the portal, or whose `parcela` has no installment number, is skipped with its reason, and the run ends `PARCIAL` (BACK-03 decision 8).
- A spreadsheet receivable with the same `numero + parcela` becomes an ERP receivable, without a duplicate (RN-09, RN-17).
- A receivable missing from a full load stays as it is. Nothing is deleted or marked; only the count is logged.
- The lock opens three `EM_ANDAMENTO` rows per cycle (clients, products, receivables) with the same start.
- Each run row's report records:
  - the load mode (full or incremental);
  - the number of changed items;
  - whether the run waited for the ERP usage limit (`429`), and for how many seconds in total.
- `ErpClient` gains an optional per-call wait notification on `listClientes`, `listProdutos`, and `listTitulos`. Without it, reads behave exactly as today.
- Add `GET /sync/registros` for administrators. It lists one entry per cycle, newest first, 20 per page. Each entry has the start, the type text, the result as text and as an enum, and the detail "N lidos · M alterados".
- `GET /sync/status` now covers receivables too and adds the last successful end of each type. **BREAKING (behavior):** `ultimaSincronizacaoOk` is `null` until receivables first end `SUCESSO`, which happens a few minutes after start-up.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `erp-synchronization` (introduced by `sync-clients-and-products`, not archived yet):
  - receivables are synchronized in the cycle;
  - the run record gains the report fields;
  - the lock covers three types;
  - the status covers three types;
  - the run list is added.
- `erp-integration` (introduced by `integrate-distrilux-erp`, not archived yet): reads accept an optional usage-limit wait notification.

## Impact

- **Business:** receivables reach the portal. A payment registered in the ERP appears within the next hourly run, and administrators see each cycle's outcome.
- **API:**
  - new `GET /sync/registros` (`ADMINISTRADOR`; 401 without a session, 403 for other roles, 400 for an invalid page);
  - `GET /sync/status` gains `ultimaSincronizacaoOkPorTipo`;
  - both are published in `openapi.json`.
- **Database and migrations:** none. The change uses `Titulo` and `RegistroSincronizacao` from DATA-01, and the new report fields live in `relatorio` (JSON).
- **ERP usage:** a full load with receivables is about 19 page reads against a limit of 20 requests per window of at most 60 s. A `429` is waited out by the ERP client, as today, and recorded in the report (RN-15).
- **Security:** the run list is restricted to administrators. Details and texts never carry the ERP key or response bodies. Receivable data is not logged.
- **Observability:** one log line per type, as in BACK-03, plus the number of receivables missing from a full load.
- **Documentation:** change summary in `docs/changes/`. The design records that on-demand syncs stay unrecorded (BACK-03 decision 6). ADR-0003 already covers a new sync type.

## Non-goals

- Recording on-demand syncs. The prototype's "Sob demanda" rows are deferred to the salesperson's "Atualizar do ERP" task (see design).
- An on-demand receivable sync, and any receivable API or screen (open balance, credit, overdue lists).
- The spreadsheet history load (`CARGA_HISTORICO`). Its rows are not listed.
- Changing the ERP client's retry policy, adding request pacing, or any schema change.

## Decisions taken with the developer

1. A receivable missing from a full load stays as it is; only its count is logged.
2. The mode of each row is deduced from history: no earlier `SUCESSO` of the type means a full load. New rows also record it in `relatorio`.
   - The cycle's type text follows the prototype: "Incremental · clientes, produtos, títulos" when every type was incremental, and "Carga completa · clientes, produtos, títulos" when every type was a full load, naming the cycle's types in that order (a BACK-03 cycle: "Incremental · clientes, produtos").
   - Otherwise it is "Incremental · carga completa de <tipos>", for example "Incremental · carga completa de títulos".
3. Result texts:
   - `SUCESSO` with no wait: "OK".
   - `SUCESSO` with a wait: "Limite de uso atingido (429) · aguardou N s e continuou".
   - `PARCIAL`: "Parcial · N item(ns) ignorado(s)".
   - `FALHA`, ERP unavailable: "Falhou · ERP fora do ar (<status>)" with the `5xx` the ERP answered, "Falhou · ERP fora do ar (sem resposta)" with no answer, "Falhou · ERP recusou a chave de acesso" for `401`/`403`, "Falhou · resposta do ERP fora do formato esperado" for an invalid answer, and "Falhou · ERP fora do ar" for a row recorded without the cause. The cause comes from the ERP client (2026-11-29).
   - `FALHA`, usage limit exhausted: "Falhou · limite de uso do ERP (429)".
   - `FALHA`, incomplete full load: "Falhou · carga incompleta".
   - `FALHA`, database error: "Falhou · erro ao gravar".
   - `FALHA`, ERP refusal of a read (a `4xx` other than `429`): "Falhou · ERP recusou a leitura (<status>)".
   - `FALHA`, any unknown cause: "Falhou · erro inesperado", with the safe technical detail in the log and in `detalhe`.
   - `FALHA`, abandoned run: "Falhou · execução interrompida".
   - `EM_ANDAMENTO`: "Em andamento".

   When the types differ, the worst result is shown with " em <tipo>". When the cycle waited and the result is `PARCIAL` or `FALHA`, " · aguardou N s" is added at the end. The route returns the text and the result as an enum.

4. ERP usage limit: rely on the ERP client's existing waits and record them (RN-15). No pacing is added.
5. The wait notification is a per-call option (`listTitulos(query, { onRateLimitWait })`), also on `listClientes` and `listProdutos`.
6. The report keeps a boolean and the total seconds waited.
7. Pagination follows BACK-05 (`feat/customersApi`): query `pagina` (integer ≥ 1, default 1), a fixed page of 20 cycles, and the answer `{ itens, total, pagina, tamanhoPagina }`.
8. A `parcela` without an installment number is skipped with its reason, and the run is `PARCIAL`. "1/3", "01/03", and "1 de 3" are accepted, as found by the spreadsheet diagnosis.
9. `ultimaSincronizacaoOk` stays `null` until the first `SUCESSO` of receivables.
10. BACK-03 cycles (two rows) are listed, and their detail sums only the types they have. `CARGA_HISTORICO` rows are not listed.
