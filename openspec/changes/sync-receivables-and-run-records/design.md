# Design: Synchronize receivables and record ERP sync runs

See `proposal.md` for the motivation and the decisions taken with the developer, and the delta specs for the behavior.

## Context

- BACK-03 (`sync-clients-and-products`, branch `feat/clientProductSync`, not merged) provides the `sync` module:
  - `SyncService` runs clients, then products, each in its own guard;
  - the full load and the incremental start (start of the last `SUCESSO` − 5 min);
  - the per-page upsert with item-by-item fallback for data errors;
  - the advisory lock with `EM_ANDAMENTO` rows, the hourly schedule, and `GET /sync/status`.

  This branch starts from it.

- DATA-01 provides `Titulo`:
  - unique `numero + parcela`;
  - `parcela` as an `Int`, and `numero` and `pedidoErp` as `String`;
  - `origem`, `status` (`EM_ABERTO`, `VENCIDO`, `PAGO`), and nullable `atualizadoNoErpEm`.

  It also provides `RegistroSincronizacao` with `relatorio Json?` and the type `SINCRONIZACAO_TITULOS`. No migration is needed.

- BACK-02 provides `listTitulos`. The ERP sends `numero` and `pedidoErp` as integers and `parcela` as text ("1/3"). The read retry loop waits on `429` up to three times, at most 60 s each. The key allows 20 requests per window of at most 60 s.
- BACK-05 (`feat/customersApi`) sets the pagination shape used here: `pagina` and `{ itens, total, pagina, tamanhoPagina }`.

## Goals / Non-Goals

- Goal: receivables in the same cycle and under the same rules as clients and products, with no new scheduling or locking mechanism (ADR-0003).
- Goal: everything the run list shows comes from the run rows, so BACK-03 rows are listed too.
- Non-goal: request pacing, an on-demand receivable sync, recording on-demand syncs, and any receivable API.

## Decisions

### ERP client: per-call wait notification

`listClientes`, `listProdutos`, and `listTitulos` take an optional second argument, `{ onRateLimitWait?: (seconds: number) => void }`. In the read loop, when the retry policy decides to wait after a `429`, the notification is called with the delay in seconds before the wait. The delay is `Retry-After`, or the backoff when it is absent. Transient (`5xx`, timeout) waits are not notified. Without the argument, nothing changes.

- Per call, not per client: the shared `ErpClient` is created once in `server.ts`, and an on-demand sync may read at the same time as the cycle. A factory-level callback could attribute a wait to the wrong type.
- Rejected: returning the waits with the page. That would change every read's return type and every caller.

### Receivable mapping

| ERP field                            | Titulo              | Rule                                                                             |
| ------------------------------------ | ------------------- | -------------------------------------------------------------------------------- |
| `numero`                             | `numero`            | `String(numero)`                                                                 |
| `parcela`                            | `parcela`           | integer before "/" or "de": `^\s*(\d+)\s*(?:/\|de)\s*\d+\s*$` (case-insensitive) |
| `cliente`                            | `clienteId`         | id of the portal `Cliente` whose `codigoErp` is `cliente`                        |
| `pedidoErp`                          | `pedidoErp`         | `String(pedidoErp)`                                                              |
| `valorCentavos`                      | `valorCentavos`     | as sent (integer cents, RN-13)                                                   |
| `emissao`, `vencimento`, `pagamento` | same                | date only (`@db.Date`); `pagamento` may be `null`                                |
| `status`                             | `status`            | as sent                                                                          |
| `atualizadoEm`                       | `atualizadoNoErpEm` | as sent                                                                          |
| —                                    | `origem`            | `ERP`                                                                            |

- The installment pattern accepts "1/3", "01/03", and "1 de 3", as the spreadsheet diagnosis found. Anything else, including a bare "3" or "única", is skipped with the reason "invalid installment".
- The client is looked up once per page: one query for the page's client codes, mapped to ids. A receivable whose code is not found is skipped with the reason "client not in the portal". A skipped receivable is recorded as `{ codigo: "<numero> <parcela>", motivo }`, which holds no personal data.
- The comparison that decides whether to write uses every mapped field, including `origem` and `clienteId`. So a spreadsheet row with the same key is rewritten as `origem` `ERP`, and an unchanged ERP row is not.

### Generalizing the type handler

`TypeHandler` gets a `keyOf(row)` function in place of `codigoErp`: the ERP code for clients and products, and `numero + parcela` for receivables. It also gets an optional `deactivateExcept`, which receivables do not have, and a `prepare(page)` step that turns ERP items into rows or skipped items. For receivables, `prepare` is where the client lookup and the installment parsing happen.

- The full-load completeness check applies to receivables, with keys of `numero + parcela`: distinct keys equal to the ERP's total, and the total unchanged between pages. If it fails, the run is `FALHA` ("carga incompleta"). Otherwise a run that missed items moved between pages would end `SUCESSO`, and those items would not be asked for again until they change.
- The BACK-03 "at least one item" rule does not apply to receivables. It exists so that an empty answer never makes everything inactive, and receivables make nothing inactive. An ERP with no receivables (total 0) ends `SUCESSO`.
- Skipped receivables (no client, invalid installment) still count as read keys for the completeness check. They were read; they just could not be written.
- At the end of a complete receivable full load, the service counts the portal receivables whose key was not read and logs that number (decision 1). It changes nothing.

### Run rows and report

- `startRun` opens three `EM_ANDAMENTO` rows with the same `iniciouEm`: clients, products, receivables. The abandoned-run rule and the busy check cover the three types. `runOnce` runs clients, products, then receivables, each in its own guard, as today.
- `finishRun` writes `relatorio`:

  ```json
  {
    "itensIgnorados": [{ "codigo": "...", "motivo": "..." }],
    "modo": "COMPLETA",
    "itensAlterados": 0,
    "esperouPorLimite": false,
    "segundosAguardandoLimite": 0
  }
  ```

  `modo` is `"COMPLETA"` or `"INCREMENTAL"`.

- `segundosAguardandoLimite` is the sum of the notified waits, rounded up to whole seconds.
- `itensAlterados` counts written rows plus rows made inactive. It is now recorded, no longer only logged.

### Cause of an unavailable ERP (2026-11-29)

`ErpIndisponivelError` gains an optional `causa: { tipo, erpStatus? }`, set where the ERP client throws it today:

- `INDISPONIVEL` with the status of the last attempt, when the retries end on a `5xx` (or a `503` asks for a wait longer than 60 s);
- `SEM_RESPOSTA` when the last attempt timed out or failed in the network;
- `CHAVE_RECUSADA` with the status on `401`/`403`;
- `RESPOSTA_INVALIDA` for a `2xx` that is not JSON or fails the response schema.

The cause is a property only. The Problem Details extensions do not include it, so the portal's `503` answer is unchanged. `safeDetail` appends it to the run detail: "ErpIndisponivelError (status 503, ERP status 502)" or "ErpIndisponivelError (status 503, cause CHAVE_RECUSADA)". The detail never holds a body or the key.

- When a read retries, the cause is the last attempt's (for example 502 then a timeout gives SEM_RESPOSTA), because the run list shows how the ERP was when the sync gave up.
- Rejected: putting the cause in the Problem Details. That would change the HTTP contract for every caller, which the developer ruled out.

### Run list

`GET /sync/registros?pagina=N` uses `authenticate` and `requireRole("ADMINISTRADOR")`. The query (`pagina`, `z.coerce.number().int().min(1).default(1)`) and the response (`tamanhoPagina: z.literal(20)`) are Zod schemas registered in OpenAPI.

- The repository reads one page of cycles:
  - it counts the distinct `iniciouEm` among `SINCRONIZACAO_*` rows;
  - it takes the page's distinct starts, newest first (`groupBy` on `iniciouEm`, `skip`/`take`);
  - it loads the rows of those starts.

  `CARGA_HISTORICO` rows are never read.

- The mode of a row is its `relatorio.modo` when present. Otherwise it is deduced: the row is a full load when no `SUCESSO` row of its type started before it. One query gets the first `SUCESSO` start per type, so the deduction needs no query per row.
- The texts are built by a pure function from the cycle's rows, which is unit-tested without a database. The failure cause comes from the start of `detalhe`, which BACK-03 already writes and which therefore also works for BACK-03 rows:
  - `ErpIndisponivelError`, read with its cause:
    - `ERP status N` → "ERP fora do ar (N)";
    - `cause SEM_RESPOSTA` → "ERP fora do ar (sem resposta)";
    - `cause CHAVE_RECUSADA` → "ERP recusou a chave de acesso";
    - `cause RESPOSTA_INVALIDA` → "resposta do ERP fora do formato esperado";
    - no cause (a BACK-03 row) → "ERP fora do ar";
  - `ErpLimiteDeUsoError` → "limite de uso do ERP (429)";
  - `Full load incomplete` → "carga incompleta";
  - `Run abandoned` → "execução interrompida";
  - `Prisma…` (every Prisma error name starts with it) → "erro ao gravar";
  - `ErpRecusouError` → "ERP recusou a leitura (<status>)", where `<status>` is the status the ERP answered. The safe detail now adds it (`ErpRecusouError (status 422, ERP status 400)`), because `status` is the portal's mapped status, not the ERP's. BACK-03 rows have no ERP status, so their text has no parentheses.
  - anything else → "erro inesperado". The safe technical detail stays in the log and in `detalhe`, and the text never shows it.
- Type names in the texts: `clientes`, `produtos`, `títulos`, always in that order. The type text names the cycle's types as the prototype does ("Incremental · clientes, produtos, títulos", "Carga completa · clientes, produtos, títulos"; a BACK-03 cycle names only its two types). A mixed cycle keeps "Incremental · carga completa de <tipos>". The worst result uses the BACK-03 severity order. Every type with the worst result is named; when their texts differ, each text names its own types and the parts are joined by "; " in cycle order. The cause is read from `relatorio.falha` (`tipo`, `causa`, `erpStatus`), written by the run; a row without it (BACK-03) gets the cause of its detail's error name, without a status. A cycle where every run is `SUCESSO` names no type; its text depends only on whether the cycle waited, with the cycle's total seconds.
- Item fields: `iniciouEm` (ISO date-time), `tipo` (text), `resultado` (enum), `resultadoTexto`, and `detalhe` ("N lidos · M alterados"). BACK-03 rows have no `itensAlterados`, so they count as 0.

### Status

`statusSnapshot` covers the three types. `ultimaSincronizacaoOk` is the oldest of the three last complete ends (`SUCESSO` or `PARCIAL`), or `null` if any is missing; `ultimoResultado` is the worst of the three latest results. The response adds `ultimaSincronizacaoOkPorTipo: { clientes, produtos, titulos }`. Existing fields keep their names and types.

### On-demand syncs stay unrecorded (deliberate)

The prototype's records screen shows "Sob demanda" rows. BACK-03 decision 6 stands: an on-demand client sync writes no `RegistroSincronizacao` row, so it can never move the incremental start, and the run list shows only scheduled cycles. Recording on-demand syncs is deferred to the task that builds the salesperson's "Atualizar do ERP" button. It will record them with a mark that the incremental start ignores, for example a `relatorio` flag excluded from `lastSuccessfulStart`.

### Files compared with the task (2026-11-29)

- Receivables live in `src/modules/sync/sync-titulos.service.ts`, as the task asks: the receivable handler, `prepareTitulos`, `toTituloData`, `parseParcela`, `tituloKey`, and the `TituloKey`/`TituloData` types. `sync.service.ts` still runs the cycle and imports the handler from it.
- The run records did not go to a separate `sync-run.repository.ts`. The lock (`pg_advisory_xact_lock`) and the three `EM_ANDAMENTO` rows are opened in the same transaction of the BACK-03 `SyncRepository`; a separate repository would need the transaction passed between two repositories. The run list texts live in `sync-runs.ts`.
- `sync.router.ts` and `sync.openapi.ts` already existed since BACK-03 and were changed, not created.
- Roles: the task's detail says "para TI e gerente", but its checklist asks for `403` for a manager and its main text says "só para o papel administrador". This change follows the checklist: only `ADMINISTRADOR` (PRD 4.2: IT is the administrator).

## Risks / Trade-offs

- [A full load with receivables (about 19 reads) meets the usage limit of 20 per window] → The ERP client waits on `429` (RN-15), and the wait is recorded and shown. If an on-demand sync or a second process uses the window, the cycle takes a few minutes longer.
- [Waits make a run longer than 30 minutes and it is taken as abandoned] → This needs many exhausted waits. Each read waits at most 3 × 60 s and the limit refreshes every minute, so a cycle stays far below 30 minutes. If waits become frequent, revisit the threshold (ADR-0003).
- [Receivables of a client the portal lacks keep the receivable run `PARCIAL`] → A `PARCIAL` run that read every page moves the receivable start when the client run of its cycle was complete too (2026-11-29 review, PM decision). Otherwise one receivable that can never be linked kept receivables `PARCIAL` for good and turned every hourly cycle into a full load (about 19 of the 20 ERP reads per window). A receivable skipped because its cycle's client run failed is read again until a client run is complete; one skipped for its own data stays in the report and is read again when the ERP changes it.
- [`ultimaSincronizacaoOk` is `null` after deployment] → It lasts until the first receivable run is complete (`SUCESSO` or `PARCIAL`), a few minutes after start-up, because the schedule runs at once (decision 9). A `PARCIAL` run counts, so receivables that stay `PARCIAL` do not hide the last synchronization (US-002, criterion 4).
- [Cause read from `detalhe` text] → `detalhe` is written only by this module, with fixed prefixes. A test pins each prefix.

## Migration Plan

- No database migration. The first cycle after deployment runs incremental for clients and products and a full load for receivables, about 14 pages.
- Rollback: revert the branch. Receivable rows written stay valid, and BACK-03 ignores the receivable run rows, because its types do not include them.
- OpenSpec: this change modifies requirements introduced by `integrate-distrilux-erp` and `sync-clients-and-products`. Archive those two before this one.

## ADR

None. ADR-0003 already says a new sync type takes the same lock and its own `EM_ANDAMENTO` row, and that a run that cannot finish is never `SUCESSO`; this change keeps both rules. The per-call wait notification is local to the ERP client's read API (ADR-0001 unchanged).
