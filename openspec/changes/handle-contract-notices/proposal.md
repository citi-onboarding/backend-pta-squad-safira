## Why

Two of DistriLux's six contracts passed their notice deadline without anyone noticing, because the sales manager has to remember to open the contract list. E03 (US-022, US-017) shows the contracts that need a decision and the orders stuck with finance as soon as the manager opens the portal or the app, and lets her mark each contract notice as handled. The database already has `Contrato.avisoTratadoEm` and `avisoTratadoPorId`, but the API always answers `avisoTratadoEm: null` (BACK-11) and nothing writes them.

## What Changes

- **Contract list and detail.** `avisoTratadoEm` returns the stored time, and the new `avisoTratadoPorNome` returns the name of the manager who handled the notice, both null while it is not handled.
- **`POST /contratos/:id/aviso-tratado` (`GERENTE` only).** Stores the signed-in manager and the service time. A contract in `EM_DIA` or `VENCIDO` gives `409 CONTRATO_SEM_AVISO`; a notice already handled gives `409 AVISO_JA_TRATADO`, including when two requests race. An unknown contract gives 404.
- **`GET /avisos` (`GERENTE` only).** One list for the portal and the app:
  - `contratos`: contracts in `AVISAR` or `PRAZO_DE_AVISO_VENCIDO` whose notice is not handled, ordered like the contract list. The status comes from the same rules as `GET /contratos`, never recomputed differently.
  - `pedidos`: orders in `AGUARDANDO_FINANCEIRO` for more than one business day (Recife calendar, Monday to Friday), with client, salesperson, and total. They leave the list when finance decides; they are never marked as handled.
- A handled notice never comes back, even when the contract moves from `AVISAR` to `PRAZO_DE_AVISO_VENCIDO`.
- The web dashboard, the contract list, the menu counter, and the app "Avisos" tab consume these routes in their own repositories, with their own changes.

### Scope

- **Included:** the three backend behaviors above, their OpenAPI, and the seed contracts staying one `AVISAR` and one `PRAZO_DE_AVISO_VENCIDO`, not handled.
- **Deferred or out of scope:**
  - Undoing "handled" (not requested).
  - Holidays in the business-day count (`addBusinessDays` counts Monday to Friday only).
  - Pushing notifications (e-mail, push); the notices are read when the screens open.
  - Creating orders in `AGUARDANDO_FINANCEIRO`, which arrives with E07. Until then the order list is empty in practice and tests write an order in that status.

## Capabilities

### New Capabilities

- `pending-notices`: the manager's list of contract notices to handle and orders waiting for finance, read by the portal and the app.

### Modified Capabilities

- `contract-deadlines`: extends the active BACK-11 delta (and the IA-04 delta) with who handled a notice and when, and the action that marks it as handled.

## Impact

- **Business:** delivers US-022 and the manager side of US-017; closes "contracts expired without anyone noticing".
- **API:**
  - **BREAKING for strict clients:** `GET /contratos` and `GET /contratos/{id}` gain the required nullable `avisoTratadoPorNome`, and `avisoTratadoEm` changes from always null to a nullable date-time. The web reads the contract list with a strict schema, so its E03 change ships in the same release as this one (as in ADR 0011).
  - New `POST /contratos/{id}/aviso-tratado` and `GET /avisos`.
  - The generated `openapi.json` changes.
- **Database:** uses the existing `Contrato.avisoTratadoEm`, `avisoTratadoPorId`, `Pedido`, and `HistoricoStatus`. No migration.
- **Security:** only `GERENTE` reads notices or marks them; other roles get 403. The responses carry only names, codes, and totals already shown on the contract and order screens. No new logs.
- **Observability:** no change.
- **Documentation:** OpenAPI, this change, `docs/changes/handle-contract-notices.md`, and ADR 0012 (the notices read the contracts through the app, the shared list item, and the delivery coupled to the web).
