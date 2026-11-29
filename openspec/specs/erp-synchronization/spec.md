# erp-synchronization Specification

## Purpose

Keeps the portal's copy of ERP clients, products, and receivables current through scheduled and on-demand runs, records each run, and reports how fresh the data is.

## Requirements

### Requirement: Full load on the first run

When there is no `SUCESSO` run of a type yet, the synchronization SHALL read every page of clients (or products) from the ERP without a change filter and write them all. A client or product that exists in the portal but is not in that full load SHALL become inactive (client status `INATIVO`, product `ativo = false`) and MUST NOT be deleted. Items SHALL be made inactive only when the full load read at least one item and exactly as many distinct items as the ERP's total, and that total did not change between pages; otherwise nothing is made inactive and the run is recorded as `FALHA`, so the next run repeats the full load.

#### Scenario: Empty portal

- **WHEN** the first run reads 3 pages of clients and 2 pages of products from the ERP
- **THEN** every client and product of those pages exists in the portal with the ERP values

#### Scenario: Item missing from the full load

- **WHEN** the portal has a product that the full load does not bring
- **THEN** that product stays in the portal with `ativo = false`

#### Scenario: Incomplete full load

- **WHEN** a full load reads no item, or the ERP's total changes between pages
- **THEN** no client or product is made inactive, and the run is recorded as `FALHA`

### Requirement: Incremental runs

After a `SUCESSO` run of a type, the next run of that type SHALL ask the ERP only for what changed since 5 minutes before the start of the last `SUCESSO` run of that type (`atualizadoDesde`), 50 items per page, and SHALL read every page of the answer. A `PARCIAL` or `FALHA` run MUST NOT move that start.

#### Scenario: Only changes are requested

- **WHEN** the last successful client run started at 2026-11-27T10:00:00Z
- **THEN** the next client run asks the ERP for clients changed since 2026-11-27T09:55:00Z, page by page with 50 items per page

#### Scenario: Partial run does not move the start

- **WHEN** the last `SUCESSO` client run started at 2026-11-27T10:00:00Z and a later client run at 11:00 ended `PARCIAL`
- **THEN** the next client run still asks for clients changed since 2026-11-27T09:55:00Z

#### Scenario: Change reaches the portal

- **WHEN** a client's credit limit, a product's description, or a product's table price changes in the ERP before a run
- **THEN** after that run the portal shows the new value

### Requirement: Upsert by ERP code

Clients and products SHALL be written by their ERP code, so that running the synchronization again never creates a second row for the same code, and a row whose ERP values did not change is not rewritten. The client keeps code, company name, CNPJ, city, state, segment, ERP salesperson code, credit limit in cents, status (Ativo, Bloqueado, Inativo), and ERP update time; the product keeps code, description, category, unit, table price in cents, active flag, and ERP update time.

#### Scenario: Running twice

- **WHEN** the same full load runs twice in a row
- **THEN** the number of clients and products is the same after both runs, and the second run rewrites no row

#### Scenario: Blocked client keeps its status

- **WHEN** the ERP sends a client with status `BLOQUEADO`
- **THEN** the portal stores that client with status `BLOQUEADO`

### Requirement: An item that cannot be written does not block the others

When a page cannot be written as a whole because of an item's own data (a value already used by another row, such as the CNPJ; a text longer than its column; a number out of its column's range), the synchronization SHALL write its items one by one, skip only the items that fail for one of those reasons, and go on with the next pages. The run SHALL be recorded as `PARCIAL`, with the number of skipped items in `erros` and `pendencias` and each skipped ERP code with the reason in the report, without personal data. A `PARCIAL` run does not move the incremental start, so the next run asks for the same changes again and tries the skipped item again, while every other item keeps being written. Any other write failure, including a temporary database failure (no free connection, transaction timeout, write conflict or deadlock) or an unknown one, SHALL stop the run as `FALHA` without skipping items, so the next run asks for the same changes again.

#### Scenario: Two clients with the same CNPJ

- **WHEN** the first page has two clients with the same CNPJ and the run is repeated on later hours
- **THEN** every other client of every page is written, the second of the two is skipped and recorded with its ERP code, each run is `PARCIAL`, and, because no client run ended `SUCESSO`, every one of them is a full load

#### Scenario: Temporary database failure while writing

- **WHEN** writing a page fails because of a temporary database failure, such as a write conflict
- **THEN** no item is skipped, the run is recorded as `FALHA`, and the next run asks for changes since the same start time as before

### Requirement: Data stays available when the ERP fails

Each page SHALL be written in its own transaction. When the ERP is unavailable or its usage limit persists after the ERP client's waits, the run SHALL stop, keep the pages already written and the data the portal had before, record the failure, and leave the next run to start from the same point.

#### Scenario: ERP down

- **WHEN** the ERP is unavailable during a run
- **THEN** the clients and products already in the portal can still be read, the run is recorded with result `FALHA`, and the next run asks for changes since the same start time as before

#### Scenario: Usage limit reached

- **WHEN** the ERP answers a page with `429` and `Retry-After`, and then with the page
- **THEN** the run waits, completes with result `SUCESSO`, and every item of that page is written exactly once

#### Scenario: Usage limit exhausted in the middle of a run

- **WHEN** the ERP keeps answering `429` on the second page until the ERP client gives up, and a later run finds the limit released
- **THEN** the first run is recorded as `FALHA` with the first page kept, and the later run completes with the same number of rows as an uninterrupted run, without duplicates

### Requirement: Run record

Every scheduled cycle SHALL write one `RegistroSincronizacao` row for clients, one for products, and one for receivables, all created as `EM_ANDAMENTO` with the same start when the cycle starts. Each row ends with:

- the type, start, end, and result (`SUCESSO`, `PARCIAL`, or `FALHA`);
- the items read from the ERP, counted even when their page could not be written;
- the number of errors, and a safe error detail when it fails.

Each row's report SHALL hold the skipped items with their reasons, the load mode (full or incremental), the number of changed items, whether the run waited for the ERP usage limit, and the total seconds it waited, and, for a failed run, its cause as structured fields (kind, ERP cause, and ERP status). An abandoned run's report holds its cause too. The detail and the report MUST NOT contain the ERP key, response bodies, or personal data. Each finished type SHALL also be logged with its result, counts, duration, and safe detail.

#### Scenario: Successful run

- **WHEN** a client run reads 120 clients, 7 of them new or changed, and writes them without errors or waits
- **THEN** its row has type `SINCRONIZACAO_CLIENTES`, a start and an end, result `SUCESSO`, 120 items read, 0 errors, no detail, and a report with 7 changed items, no wait, and the load mode

#### Scenario: Failed run

- **WHEN** a product run fails because the ERP is unavailable
- **THEN** its row has type `SINCRONIZACAO_PRODUTOS`, result `FALHA`, 1 error, and a detail naming the failure without the ERP key, and the client and receivable runs of the same cycle are not affected

#### Scenario: Run that waited for the usage limit

- **WHEN** a receivable run receives `429` with `Retry-After: 30` twice and then reads every page
- **THEN** its row is `SUCESSO`, and its report records that it waited, 60 seconds in total

#### Scenario: Three rows per cycle

- **WHEN** a cycle starts
- **THEN** three `EM_ANDAMENTO` rows exist, one per type, with the same start, and a second trigger reads nothing from the ERP

### Requirement: Hourly schedule without overlap

The synchronization SHALL run when the application starts and then at least every hour. Two runs MUST NOT overlap, even across application processes: a run that finds another one in progress SHALL not start. A run still `EM_ANDAMENTO` 30 minutes after its start is considered abandoned by a stopped process: the next run records it as `FALHA` and proceeds. When the application stops, it SHALL wait for the run in progress to finish before closing the database, so that no run is left behind by a normal shutdown.

#### Scenario: Run in progress

- **WHEN** a run is triggered while another one is still in progress
- **THEN** the second trigger does not read the ERP nor write any row

#### Scenario: Abandoned run

- **WHEN** a run is still `EM_ANDAMENTO` 31 minutes after its start
- **THEN** the next run records it as `FALHA` and runs

#### Scenario: Shutdown during a run

- **WHEN** the application is asked to stop while a run is in progress
- **THEN** the run finishes and records its result before the database is closed

#### Scenario: Retry after a failure

- **WHEN** a run fails because the ERP is down
- **THEN** the next hourly run tries again without any manual action

### Requirement: On-demand client synchronization

`POST /sync/clientes/:codigo` SHALL let an administrator synchronize one client from the ERP at once, writing it by its ERP code. It MUST NOT write a `RegistroSincronizacao` row. When the ERP no longer has that client, the portal client SHALL become inactive and the route SHALL answer 404. When a scheduled run is in progress, either before reading the ERP or when writing, the route SHALL answer 409 and write nothing. When the client's own data cannot be written (a CNPJ already used by another client, a text longer than its column, or a number out of its column's range), the route SHALL answer 409 and write nothing. An invalid code answers 400, and an ERP refusal other than 404 answers 422.

#### Scenario: Administrator synchronizes a client

- **WHEN** an administrator calls the route for a client the ERP has
- **THEN** the route answers 200 with the client's code and status, and the portal holds the ERP values

#### Scenario: Client no longer in the ERP

- **WHEN** an administrator calls the route for a code the ERP answers with 404, and the portal has that client
- **THEN** the route answers 404 and the portal client has status `INATIVO`

#### Scenario: Other roles

- **WHEN** a salesperson, sales manager, or finance user calls the route
- **THEN** the system answers 403 and reads nothing from the ERP

#### Scenario: Scheduled run in progress

- **WHEN** an administrator calls the route while a scheduled run is in progress
- **THEN** the route answers 409

#### Scenario: Scheduled run starts while the ERP is being read

- **WHEN** a scheduled run starts after the on-demand sync checked for runs but before it writes the client
- **THEN** the on-demand sync writes nothing and answers 409

#### Scenario: Client data conflicts with another client

- **WHEN** an administrator calls the route for a client whose CNPJ in the ERP already belongs to another portal client
- **THEN** the route answers 409, the client is not written, and the other client is unchanged

### Requirement: Receivable synchronization

Every scheduled cycle SHALL synchronize receivables after clients and products, 50 per page, every page. A run is complete when it read every page, so it ended `SUCESSO` or `PARCIAL`. A receivable run moves the incremental start only when it and the client run of the same cycle are both complete, so receivables skipped because a client run failed are read again once clients are synchronized. The receivable run SHALL be a full load when no receivable run moved the start; otherwise it SHALL read only what changed since 5 minutes before the start of the last one that did. Each issue, due, and payment date SHALL be an ERP date (`YYYY-MM-DD`) or date-time with an offset, and only its calendar day, as the ERP wrote it, SHALL be stored; any other value is an answer outside the ERP contract. A receivable SHALL be written by its `numero` and installment number, so that a second run never creates a second row and an unchanged receivable is not rewritten. It SHALL keep the ERP number and order number as text, the installment number, the amount in cents, the issue, due, and payment dates, the status (`EM_ABERTO`, `VENCIDO`, `PAGO`) as sent, the ERP update time, the portal client whose ERP code is the receivable's client, and the origin `ERP`. The installment number is the number before "/" or "de" in the ERP value ("1/3", "01/03", and "1 de 3" all give 1). A receivable with the same number and installment loaded from the spreadsheet SHALL become the ERP receivable, with the ERP values and origin `ERP`, without a second row (RN-09, RN-17). A receivable in the portal that a full load does not bring SHALL stay as it is: it MUST NOT be deleted or changed, and only their count is logged.

#### Scenario: First receivable load

- **WHEN** no receivable run ended `SUCESSO` and the ERP has receivables of clients that are in the portal
- **THEN** after the cycle each of them exists with the ERP values, origin `ERP`, and installment 1 for "1/3"

#### Scenario: Paid receivable stops being open

- **WHEN** a receivable is `EM_ABERTO` in the portal and the ERP now sends it as `PAGO`, with a payment date and a later update time
- **THEN** after the next cycle the receivable is `PAGO` with that payment date, and it is no longer among the client's open receivables

#### Scenario: Spreadsheet receivable taken over by the ERP

- **WHEN** the portal has a receivable from the spreadsheet and the ERP sends one with the same number and installment
- **THEN** after the cycle there is one row for that number and installment, with origin `ERP` and the ERP values

#### Scenario: Installment written in other forms

- **WHEN** the ERP sends receivables with installments "01/03" and "2 de 3"
- **THEN** they are stored with installments 1 and 2

#### Scenario: Running twice

- **WHEN** the same receivables are read in two cycles in a row
- **THEN** the number of receivables is the same after both, and the second cycle rewrites none and records 0 changed receivables

#### Scenario: Receivable missing from a full load

- **WHEN** the portal has a receivable that the receivable full load does not bring
- **THEN** the receivable stays unchanged and the run is not `FALHA` because of it

#### Scenario: Incremental receivables

- **WHEN** the last successful receivable run started at 2026-11-27T10:00:00Z
- **THEN** the next receivable run asks the ERP for receivables changed since 2026-11-27T09:55:00Z, page by page with 50 per page

#### Scenario: ERP down during receivables

- **WHEN** the ERP is unavailable while the cycle reads receivables
- **THEN** the receivable run is `FALHA`, the client and product runs of the same cycle are not affected, and the next cycle asks for receivables since the same start as before

### Requirement: Receivable that cannot be linked is skipped

A receivable whose client is not in the portal, or whose installment has no number before "/" or "de", SHALL be skipped and recorded in the run's report with its number, installment, and reason, without personal data, while the other receivables are written. The receivable run SHALL end `PARCIAL`. A `PARCIAL` receivable run is complete, so it moves the incremental start when the client run of its cycle is complete too: a skipped receivable is read again when the ERP changes it, at the next full load, or, when the client run of its cycle failed, in every cycle until a client run is complete.

#### Scenario: Client not in the portal

- **WHEN** the ERP sends a receivable of a client code the portal does not have
- **THEN** that receivable is not written and is recorded with its number and the reason, every other receivable is written, and the receivable run is `PARCIAL`

#### Scenario: Installment without a number

- **WHEN** the ERP sends a receivable whose installment is "única"
- **THEN** that receivable is skipped and recorded with the reason, and the receivable run is `PARCIAL`

#### Scenario: A receivable that is never linked does not repeat the full load

- **WHEN** the first receivable run ended `PARCIAL` at 10:00 because one receivable's client is not in the ERP's client list, and client runs ended `SUCESSO` at 10:00 and 11:00
- **THEN** the 11:00 receivable run is incremental and asks the ERP for receivables changed since 09:55

#### Scenario: Receivables of a client whose run failed are read again

- **WHEN** the 10:00 cycle ended `SUCESSO`, the 11:00 client run failed, and the 11:00 receivable run ended `PARCIAL` because the receivable of a new client could not be linked
- **THEN** the 12:00 receivable run asks the ERP for receivables changed since 09:55, and writes that receivable after the 12:00 client run brought the client

#### Scenario: Date with time and offset

- **WHEN** the ERP sends a due date of "2026-03-15T22:00:00-03:00" for a receivable, twice
- **THEN** the receivable is stored with due date 2026-03-15 and is not rewritten by the second run

#### Scenario: Date outside the contract

- **WHEN** the ERP sends a receivable whose due date is "15/03/2026"
- **THEN** the receivable run is `FALHA` with the cause "resposta do ERP fora do formato esperado"

### Requirement: Synchronization status of every type

`GET /sync/status` SHALL return `{ ultimaSincronizacaoOk, ultimoResultado, ultimaSincronizacaoOkPorTipo }` to any signed-in user.

- `ultimaSincronizacaoOk` is the end time of the oldest of the last complete client, product, and receivable runs, where a complete run ended `SUCESSO` or `PARCIAL`: the portal holds the ERP data except the skipped items its report lists. It is `null` when any of the three types never had a complete run.
- `ultimoResultado` is the worst of the latest client, product, and receivable results (`FALHA` worse than `EM_ANDAMENTO`, worse than `PARCIAL`, worse than `SUCESSO`), or `null` when nothing ran yet.
- `ultimaSincronizacaoOkPorTipo` has `clientes`, `produtos`, and `titulos`, each the end time of that type's last complete run, or `null`.

#### Scenario: Every type succeeded

- **WHEN** the last successful client, product, and receivable runs ended at 10:05, 10:03, and 10:07
- **THEN** the route answers 200 with `ultimaSincronizacaoOk` at 10:03, `ultimoResultado` `SUCESSO`, and each type's end in `ultimaSincronizacaoOkPorTipo`

#### Scenario: Receivables never succeeded

- **WHEN** clients and products have successful runs and receivables have no complete run
- **THEN** `ultimaSincronizacaoOk` is `null`, and `ultimaSincronizacaoOkPorTipo.titulos` is `null` while the other two have their ends

#### Scenario: Receivables always partial

- **WHEN** the client and product runs ended `SUCESSO` at 10:05 and 10:03, and every receivable run ended `PARCIAL`, the last one at 10:07
- **THEN** `ultimaSincronizacaoOk` is 10:03, `ultimaSincronizacaoOkPorTipo.titulos` is 10:07, and `ultimoResultado` is `PARCIAL`

#### Scenario: Latest product run failed

- **WHEN** the latest client and receivable runs succeeded and the latest product run failed
- **THEN** `ultimoResultado` is `FALHA`

#### Scenario: Latest receivable run failed

- **WHEN** the latest client and product runs succeeded and the latest receivable run failed
- **THEN** `ultimoResultado` is `FALHA`

#### Scenario: Latest client run was partial

- **WHEN** the last `SUCESSO` client run ended at 10:05, a later client run ended `PARCIAL` at 11:05, and the last `SUCESSO` product and receivable runs ended at 11:03 and 11:04
- **THEN** `ultimaSincronizacaoOk` is 11:03 and `ultimoResultado` is `PARCIAL`

#### Scenario: Without a session

- **WHEN** a request without a session calls the route
- **THEN** the system answers 401

### Requirement: Run list for administrators

`GET /sync/registros` SHALL return the scheduled synchronization cycles to administrators, 20 per page, newest first, as `{ itens, total, pagina, tamanhoPagina }`, where `pagina` is the query parameter (an integer of at least 1, default 1) and `total` is the number of cycles. A cycle is the set of client, product, and receivable runs that share the same start; spreadsheet history loads are not cycles. Each item SHALL have the cycle's start, its type text, its result as text and as an enum, and the detail "N lidos · M alterados" summing the types the cycle has.

- The type text follows the prototype. Type names are `clientes`, `produtos`, and `títulos`, always in that order.
  - When every type of the cycle was incremental, it is "Incremental · " followed by the cycle's types separated by ", " (for example "Incremental · clientes, produtos, títulos").
  - When every type was a full load, it is "Carga completa · " followed by the cycle's types.
  - Otherwise it is "Incremental · carga completa de <tipos>", naming the full-load types.
  - A run is a full load when no earlier run of its type ended `SUCESSO`.
- The result enum is the worst result of the cycle's runs (`FALHA` worse than `EM_ANDAMENTO`, worse than `PARCIAL`, worse than `SUCESSO`). When every run ended `SUCESSO`, the result text is "OK" if the cycle did not wait for the usage limit, and "Limite de uso atingido (429) · aguardou N s e continuou" otherwise, where `N` is the cycle's total seconds waited. Otherwise the result text is the worst run's text, where `N` is its number of skipped items:
  - `PARCIAL`: "Parcial · N item(ns) ignorado(s)";
  - `FALHA` because the ERP kept answering `5xx`: "Falhou · ERP fora do ar (<status>)", with the status the ERP answered;
  - `FALHA` because the ERP did not answer (timeout or network): "Falhou · ERP fora do ar (sem resposta)";
  - `FALHA` because the ERP refused the portal's key (`401` or `403`): "Falhou · ERP recusou a chave de acesso";
  - `FALHA` because the ERP's answer was not JSON or did not match the contract: "Falhou · resposta do ERP fora do formato esperado";
  - `FALHA` because the ERP was unavailable, in a row recorded without the cause: "Falhou · ERP fora do ar";
  - `FALHA` because the usage limit was exhausted: "Falhou · limite de uso do ERP (429)";
  - `FALHA` because a full load was incomplete: "Falhou · carga incompleta";
  - `FALHA` because the portal database could not write: "Falhou · erro ao gravar";
  - `FALHA` because the ERP refused a read with a status other than `429`: "Falhou · ERP recusou a leitura (<status>)", with the status the ERP answered;
  - `FALHA` for any other cause: "Falhou · erro inesperado", while the run's safe detail keeps the technical cause;
  - `FALHA` because the run was abandoned: "Falhou · execução interrompida";
  - `EM_ANDAMENTO`: "Em andamento".
- When the cycle's runs have different results, " em <tipos>" is added after the worst result's text, naming every type with that result (for example "em clientes e produtos"). When runs with the worst result have different texts, each text is followed by " em <tipos>", and they are joined by "; " in cycle order (for example "Falhou · ERP fora do ar (503) em clientes; ERP recusou a chave de acesso em produtos").
- The failure cause SHALL be read from the run's report, where the run records it as structured fields (kind, ERP cause, and ERP status), never from the text of its detail. A row recorded before the report had the cause shows the cause its detail's error name gives, without an ERP status. When the cycle waited for the usage limit and the worst result is `PARCIAL` or `FALHA`, " · aguardou N s" is added at the end, with the total seconds waited in the cycle.
- On-demand syncs are not listed.

#### Scenario: Successful incremental cycle

- **WHEN** an administrator lists the runs and the latest cycle read 3 clients, 1 product, and 4 receivables, changed 2 of them, all `SUCESSO`, incremental, with no wait
- **THEN** the route answers 200, and the first item has type "Incremental · clientes, produtos, títulos", result `SUCESSO` with text "OK", and detail "8 lidos · 2 alterados"

#### Scenario: Full-load cycle

- **WHEN** no type had a successful run before the cycle
- **THEN** that cycle's type is "Carga completa · clientes, produtos, títulos"

#### Scenario: First cycle with receivables

- **WHEN** clients and products had earlier successful runs and receivables did not
- **THEN** that cycle's type is "Incremental · carga completa de títulos"

#### Scenario: Waited and continued

- **WHEN** a cycle's runs all ended `SUCESSO` and the receivable run waited 60 seconds for the usage limit
- **THEN** its result text is "Limite de uso atingido (429) · aguardou 60 s e continuou"

#### Scenario: Different results in one cycle

- **WHEN** a cycle's client and product runs ended `SUCESSO` and its receivable run ended `FALHA` because the ERP kept answering `503`
- **THEN** its result is `FALHA` with text "Falhou · ERP fora do ar (503) em títulos"

#### Scenario: Causes of an unavailable ERP

- **WHEN** a cycle's only failed run failed because the ERP kept answering `502`, did not answer, refused the key, or answered outside the contract
- **THEN** its result text starts with "Falhou · ERP fora do ar (502)", "Falhou · ERP fora do ar (sem resposta)", "Falhou · ERP recusou a chave de acesso", or "Falhou · resposta do ERP fora do formato esperado"

#### Scenario: Failure causes

- **WHEN** a cycle's only failed run failed because the portal database could not write, because the ERP refused the read with `400`, or for an unknown cause
- **THEN** its result text starts with "Falhou · erro ao gravar", "Falhou · ERP recusou a leitura (400)", or "Falhou · erro inesperado", and the run's detail keeps the safe technical cause

#### Scenario: Two types failed for different causes

- **WHEN** a cycle's client run failed because the ERP kept answering `503`, its product run failed because the ERP refused the key, and its receivable run ended `SUCESSO`
- **THEN** its result text is "Falhou · ERP fora do ar (503) em clientes; ERP recusou a chave de acesso em produtos"

#### Scenario: Partial after a wait

- **WHEN** a cycle's receivable run ended `PARCIAL` with 2 skipped items, its other runs `SUCESSO`, and the cycle waited 45 seconds
- **THEN** its result text is "Parcial · 2 item(ns) ignorado(s) em títulos · aguardou 45 s"

#### Scenario: Cycle in progress

- **WHEN** a cycle's runs are still `EM_ANDAMENTO`
- **THEN** its result is `EM_ANDAMENTO` with text "Em andamento"

#### Scenario: Cycle from before receivables

- **WHEN** a cycle has only a client run and a product run, both incremental
- **THEN** it is listed with type "Incremental · clientes, produtos", and its detail sums only those two runs

#### Scenario: Pages

- **WHEN** 25 cycles exist and an administrator asks for page 2
- **THEN** the answer has 5 items, `total` 25, `pagina` 2, and `tamanhoPagina` 20, and they are the 5 oldest cycles

#### Scenario: Invalid page

- **WHEN** an administrator asks for page 0 or a page that is not a number
- **THEN** the route answers 400

#### Scenario: Other roles

- **WHEN** a salesperson, sales manager, or finance user lists the runs
- **THEN** the route answers 403

#### Scenario: Without a session

- **WHEN** a request without a session lists the runs
- **THEN** the route answers 401
