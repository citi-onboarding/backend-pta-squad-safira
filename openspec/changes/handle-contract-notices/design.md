## Context

See proposal.md for the motivation. The current state:

- `Contrato.avisoTratadoEm` and `avisoTratadoPorId` exist; the contracts repository already reads `avisoTratadoEm`, but `contracts.service.ts` answers `null` and `contracts.schemas.ts` declares `z.null()` (BACK-11 left it for this task).
- `ContractsService.list` derives `situacao` and `diasAteDataLimite` with the service clock and the Recife date. `src/shared/contracts/` already holds the contract rules other modules need (`notice-deadline.ts`, `expired-contract.ts`, `contract-expiry.schemas.ts`).
- Orders in `AGUARDANDO_FINANCEIRO` exist as a status, but no flow writes it yet (E07). `HistoricoStatus` records every transition with its time.
- `addBusinessDays` in `src/shared/credit/business-date.ts` counts Monday to Friday, without holidays.
- This branch is stacked on IA-04 (`feat/contractProposalImpl`), which also changes `contracts.schemas.ts` and `contracts.service.ts`.

## Goals / Non-Goals

**Goals:**

- One read for the portal and the app, with the same status rules as the contract list.
- A notice is handled once, by one manager, even under concurrent requests.
- No module imports another module.

**Non-Goals:**

- A notices table or a stored "notice" entity: a notice is a contract in the right status without `avisoTratadoEm`.
- Caching or counting endpoints: the menu counter is the length of the two lists.

## Decisions

### 1. `GET /avisos` lives in a new `notices` module, fed by the contracts service through the app

The `notices` module owns the route and the order query. For contracts it depends on an interface, `ContractNoticeSource` (`listContracts(): Promise<ContractListItem[]>`), that `src/app/create-app.ts` implements with the same `ContractsService` instance the contract routes use. The notices service keeps the items in `AVISAR` or `PRAZO_DE_AVISO_VENCIDO` with `avisoTratadoEm` null, in the order the list already has.

- **Why:** the task asks to reuse the contracts read and not recompute the status; going through the service guarantees the same clock, the same rules, and the same order. Modules stay isolated because only the app knows both.
- **Rejected:** putting `/avisos` in the contracts module, which would make it read orders; moving `getNoticeStatus` to `src/shared` and recomputing in `notices`, which duplicates the read and its order.

### 2. The contract list item schema moves to `src/shared/contracts/`

`contractStatusSchema` and `contractListItemSchema` (OpenAPI names `ContractNoticeStatus` and `ContractListItem`) move to `src/shared/contracts/contract-list-item.schemas.ts`. The contracts module and the notices module both import it, so the published component stays one and the notice items are the list items by construction.

- **Rejected:** a second schema in `notices`, which can drift from the list.

### 3. Orders are read directly in the notices repository

The notices repository reads `Pedido` in `AGUARDANDO_FINANCEIRO` with its client, salesperson, and the latest `HistoricoStatus` whose `para` is `AGUARDANDO_FINANCEIRO`. An order without such an entry is not listed: the spec counts the wait from the history only. The service filters in code: the order is listed when the Recife date of today is on or after `addBusinessDays(startDate, 2)`. The set of orders waiting for finance is small, so no query-side date logic is needed.

- **Rejected:** `atualizadoEm` as the start of an order without history. It is `@updatedAt`, so any later write to the order would restart the wait and hide the order.
- **Why "2":** `addBusinessDays(friday, 1)` is Monday, the first business day; "more than one business day" starts on the second.

### 4. Marking as handled is a conditional update in the contracts module

`POST /contratos/:id/aviso-tratado` goes through `ContractsService.markNoticeHandled(id, gerenteId)`:

1. Read the contract: absent → 404.
2. `avisoTratadoEm` set → 409 `AVISO_JA_TRATADO`. This comes before the status, so a handled notice whose contract later becomes `VENCIDO` still answers "already handled".
3. `situacao` from `getNoticeStatus` with the service clock is `EM_DIA` or `VENCIDO` → 409 `CONTRATO_SEM_AVISO`.
4. `updateMany` where `id` matches and `avisoTratadoEm` is null, with `avisoTratadoPorId` and `avisoTratadoEm` from the service clock. Zero rows → 409 `AVISO_JA_TRATADO` (the race lost).
5. Return the detail (200), so the screens update without another read.

The route takes no body. A JSON body must be an empty object, and a body in any other media type is refused with 400, so a form field cannot slip past the JSON check. The OpenAPI publishes the optional empty JSON body.

The new codes get their own `ContractNoticeProblem` schema, so `ContractCreateProblem` does not advertise codes that `POST /contratos` never returns.

### 5. `avisoTratadoPorNome` instead of an id

The screens show "tratado por {nome}". A nested user object would expose the user id for no use; the name is already shown elsewhere to managers.

### 6. The seed clears the handled notice of its contracts

The acceptance check ("Fernanda sees two notices, marks one, ...") must be repeatable in development, so the seed upsert sets both fields to null.

### 7. The web ships in the same release

The web reads `GET /contratos` with a strict schema, so the new `avisoTratadoPorNome` breaks its contract list and dashboard notices if the backend ships alone. As in ADR 0011, the web E03 change (which also consumes `/avisos` and the handled action) ships in the same release, and the backend PR does not reach `develop` before it.

- **Rejected:** a small web PR first that only accepts the field. It decouples the deploys at the cost of one more PR, and the web E03 change is already in progress.

### 8. One backend PR, stacked on IA-04

E03 is half a point on the backend, and the web and the app are in their own repositories with their own changes. A separate contract PR would not unblock anyone sooner. The PR targets `feat/contractProposalImpl` and is retargeted to `develop` after IA-04 merges.

## Risks / Trade-offs

- [Holidays are business days] → Accepted, as in the credit rules; an order on a holiday shows one day early. Revisit if DistriLux asks.
- [Status computed at the moment of the request] → A contract can turn `VENCIDO` between the check and the update; the window is milliseconds at midnight and the result is a harmless handled flag.
- [Stacked branch] → Conflicts if IA-04 changes the same lines in review; rebase after each IA-04 merge.
- [Orders without history are not listed] → No order flow creates one; an imported order would need its history entry.

## Migration Plan

No migration. The response change is breaking for strict clients: the web accepts `avisoTratadoEm` as a date-time already, but rejects the new `avisoTratadoPorNome`, so the web E03 change ships in the same release (decision 7). Rollback is reverting both deploys together; handled flags written meanwhile stay in the existing columns.
