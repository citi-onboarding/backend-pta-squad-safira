---
change_id: handle-contract-notices
date: 2026-12-10
status: in-progress
owners: [Luana Allatta Guerra]
tags: [contracts, notices, orders, api]
related_adrs: [ADR-0012]
openspec_change: openspec/changes/handle-contract-notices/
---

# Contract and order notices for the sales manager (E03, backend)

## Objective

Two of DistriLux's six contracts passed their notice deadline unnoticed because the manager had to remember to open the contract list. E03 (US-022, US-017) gives her one list of the contract notices to handle and the orders stuck with finance, and lets her mark each contract notice as handled.

## Change made

- `GET /contratos` and `GET /contratos/{id}` return `avisoTratadoEm` (date-time) and the new `avisoTratadoPorNome`, both null while the notice is not handled.
- `POST /contratos/{id}/aviso-tratado` (`GERENTE`) stores the signed-in manager and the service time. Checks in order: 404, `409 AVISO_JA_TRATADO`, `409 CONTRATO_SEM_AVISO` (`EM_DIA` or `VENCIDO`), then a conditional update where `avisoTratadoEm` is null, so a racing request touches no row and also gets `AVISO_JA_TRATADO`. The body must be absent or an empty JSON object; a body of another media type is refused before the JSON check.
- New `notices` module with `GET /avisos` (`GERENTE`). Its contracts come from the same `ContractsService` instance as `/contratos`, wired in `src/app/create-app.ts` through the `ContractNoticeSource` port, so status, order, and fields match the contract list (ADR-0012). Its orders are read directly from `Pedido` and the latest `HistoricoStatus` entry into `AGUARDANDO_FINANCEIRO`.
- `contractStatusSchema`, `contractListItemSchema`, and `clientReferenceSchema` moved to `src/shared/contracts/contract-list-item.schemas.ts`, so both modules publish one `ContractListItem`.
- New published schemas: `ContractNoticeProblem`, `Notices`, `OrderWaitingForFinance`, and `NoticesProblem`. `openapi.json` regenerated.
- The seed leaves the `CT-SEED-*` notices unhandled on every run.

## Resulting behavior

- A handled notice shows who handled it and when in the contract list and detail; its `situacao` does not change.
- Handling an `AVISAR` or `PRAZO_DE_AVISO_VENCIDO` notice returns 200 with the detail. A second attempt, or the loser of two concurrent attempts, gets `409 AVISO_JA_TRATADO`, and the first handler and time are kept.
- Handling an `EM_DIA` or `VENCIDO` contract returns `409 CONTRATO_SEM_AVISO` and stores nothing.
- A malformed id, a JSON body with a field, or a non-JSON body returns 400; an unknown contract returns 404.
- `GET /avisos` lists unhandled `AVISAR` and `PRAZO_DE_AVISO_VENCIDO` contracts in the contract list order. A handled notice never comes back, even after its deadline passes.
- `GET /avisos` lists orders in `AGUARDANDO_FINANCEIRO` from the second business day (Monday to Friday, Recife calendar) after their last entry into that status, the longest wait first. An order entering on Friday is out on Monday and in on Tuesday. An order without that history entry, a decided order, or an order in another status is not listed.
- With the seed, `GET /avisos` lists `CT-SEED-03` and then `CT-SEED-02`.
- Only `GERENTE` reads notices or marks them; other roles get 403 and no session gets 401.

## Impact

- **API, breaking for strict clients:** contract list and detail items gain the required nullable `avisoTratadoPorNome`. The web reads `GET /contratos` with a strict schema, so the web E03 change ships in the same release (ADR-0012). New routes `POST /contratos/{id}/aviso-tratado` and `GET /avisos` are additive.
- **Database:** no migration. Uses `Contrato.avisoTratadoEm`, `avisoTratadoPorId`, `Pedido`, and `HistoricoStatus`.
- **Security and privacy:** manager-only routes; responses carry names, codes, and totals already shown on the contract and order screens. No new logs.
- **Branching:** this branch is stacked on IA-04 (`feat/contractProposalImpl`), which also changes `contracts.schemas.ts` and `contracts.service.ts`; the PR is retargeted to `develop` after IA-04 merges.
- **Operations:** no change.

## Validations executed

Node 22.23.5, 2026-12-10, after the review fixes:

- `pnpm format:check`: "All matched files use Prettier code style!"
- `pnpm verify`: typecheck and lint passed; unit tests `Test Files 101 passed (101)`, `Tests 1918 passed (1918)`; architecture `Tests 3 passed (3)`; `spec:validate` `Totals: 33 passed, 0 failed (33 items)`; `openapi:check` passed; `skills:check` passed.
- `pnpm build`: passed.
- `pnpm test:coverage`: `Tests 1918 passed (1918)`; `All files | 97.82 | 94.69 | 96.53 | 98.38`. Coverage is measured on `src/shared/**` only.
- `pnpm test:integration`: `Test Files 18 passed (18)`, `Tests 253 passed (253)`.
- `openspec validate handle-contract-notices --strict`: "Change 'handle-contract-notices' is valid".
- `pnpm test:container`: Not applicable. No Docker, migration, health check, or delivery change.

The Red, Green, and Refactor evidence of both rounds is recorded in `tasks.md` (2.4, 3.5, 4.1, 5.1). The integration tests from the first Red were first seen failing in the review round, run against the code without the behavior (19 failures).

## Related artifacts

- Proposal: `openspec/changes/handle-contract-notices/proposal.md`
- Specifications: `openspec/changes/handle-contract-notices/specs/contract-deadlines/spec.md`, `openspec/changes/handle-contract-notices/specs/pending-notices/spec.md`
- Design: `openspec/changes/handle-contract-notices/design.md`
- Tasks: `openspec/changes/handle-contract-notices/tasks.md`
- ADR: `docs/adr/0012-notices-read-contracts-through-the-app.md`
- Related changes: `add-contract-deadlines` (BACK-11), `add-contract-proposal` (IA-04), `block-expired-contract-orders` (ADR-0011)

## Usage

- Web and app: read `GET /avisos` on opening; the pending count is `contratos.length + pedidos.length`. "Marcar como tratado" calls `POST /contratos/{id}/aviso-tratado` without a body and replaces the item with the returned detail. Show the message by `codigo` on 409.
- Contract list: "Contrato {numero}: tratado por {avisoTratadoPorNome} em {avisoTratadoEm}".

## Implementation notes

- Business days do not count holidays, as in the credit rules (`addBusinessDays`).
- Handling has no undo.
- Orders reach `AGUARDANDO_FINANCEIRO` only after E07; until then `pedidos` is empty in practice.
- The race integration test may serialize the two requests; the lost-race branch is covered by the service unit test and a repository integration test that handles a notice already handled.
