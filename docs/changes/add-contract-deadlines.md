---
change_id: add-contract-deadlines
date: 2026-12-06
status: in-progress
owners: [Beatriz R. de Holanda Cavalcanti]
tags: [contracts, notice-deadlines, api, back-11]
related_adrs: []
openspec_change: openspec/changes/add-contract-deadlines/
---

# Contract deadlines API (BACK-11)

## Objective

Give the sales manager a place to save reviewed supply contracts and see which renewal notices need attention, using the same deadlines in the contract list and the dashboard (US-020, US-021, RN-10, RN-11, RN-19).

## Change made

- `GET /contratos` lists contracts in ascending `dataLimiteAviso` order, using `numero` to break ties. The optional `situacao` and `clienteId` filters apply to the rows. `resumo` counts every contract across the four statuses. The list includes `temAditivo`, as requested by the PM.
- `GET /contratos/:id` returns the full detail. `POST /contratos` saves a reviewed contract and returns the same detail with 201. The server stores `dataLimiteAviso` as `fim` minus `avisoPrevioDias` calendar days. When there is an addendum, the submitted dates already describe the latest term.
- All three operations require a `GERENTE` session and validate requests and responses against the schemas published in the contract PR (#44).
- Each contract carries `antecedenciaAvisoDias` (question 19, answered on 2026-12-08): 30 by default, and the sales team may set a longer lead time when creating the contract, never a shorter one. An additive migration adds the column with default 30.
- The development seed upserts four fixtures by `numero`. Each run refreshes their dates relative to the current date in Recife.

## Resulting behavior

- Status is derived at request time using the Recife calendar date. If `fim` is before today, the status is `VENCIDO`. Otherwise a past deadline is `PRAZO_DE_AVISO_VENCIDO`, a deadline today or within the contract's `antecedenciaAvisoDias` (30 by default) is `AVISAR`, and a later deadline is `EM_DIA`. `diasAteDataLimite` is a signed calendar-day count.
- An unauthenticated request receives 401. An authenticated `VENDEDOR`, `FINANCEIRO`, or `ADMINISTRADOR` receives 403. A valid contract UUID with no matching row receives 404.
- Invalid requests receive 400. The validation response identifies `inicio` in `errors` when the start date is before `0001-01-01`, and `fim` when the end date is before the start date. The POST also rejects client-supplied `dataLimiteAviso` or `situacao`.
- POST uses `ContractCreateProblem` for 409 with `codigo: "CONTRATO_JA_CADASTRADO"`, including concurrent inserts, or 422 with `codigo: "CLIENTE_NAO_ENCONTRADO"` or `codigo: "DOCUMENTO_NAO_ENCONTRADO"`. The frontend uses `codigo` to select the displayed message. `detail` explains the error to developers.
- On the seed run date, `CT-SEED-04` is the only seeded contract for `C9001` and is `VENCIDO`. The three contracts for `C9002` are `CT-SEED-01` (`EM_DIA`), `CT-SEED-02` (`AVISAR`), and `CT-SEED-03` (`PRAZO_DE_AVISO_VENCIDO`).

## Impact

- The implementation follows the contract published in PR #44, including the PM's additions of `temAditivo` and the POST problem codes. Consumers can switch from mocks once the routes are deployed.
- The API uses the existing `Contrato`, `Cliente`, and `Documento` tables and the existing unique key on `numero`. Deployment uses the current schema. Reverting the implementation removes the routes and future seed upserts while preserving stored rows.
- The routes reuse the session middleware and the shared Problem Details handler. Failures include the request ID for correlation.

### Handoff

| Task     | What to use                                                                                                                                                                                                                                                                                                          |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FRONT-07 | Read `resumo` from `GET /contratos` for dashboard counts. The counts stay global even when the list is filtered.                                                                                                                                                                                                     |
| FRONT-09 | Use the ordered list, filters, `temAditivo`, and detail for the contract screen. Submit the reviewed data with POST and select error text by `codigo`.                                                                                                                                                               |
| IA-04    | Import `calcularDataLimiteAviso` from `src/shared/contracts/notice-deadline.ts` for the proposed contract. The server calculates the same deadline when saving the reviewed term. Add the planned `DOCUMENTO_JA_CONFIRMADO` code to the shared contract problem definitions when implementing document confirmation. |
| S3T15    | Use `C9001` for the expired-contract notice. Its only seeded contract is `CT-SEED-04`, with status `VENCIDO` on the seed date.                                                                                                                                                                                       |
| BACK-12  | Reuse the stored deadline and derived status for the notice flow. BACK-11 returns `avisoTratadoEm: null`. BACK-12 owns the notice list and marking a notice as handled.                                                                                                                                              |

## Validations executed

Run on 2026-12-06 with Node.js 22.23.5 after the review fixes.

| Command                 | Result                                                                                                                                                                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm format:check`     | All matched files use Prettier code style.                                                                                                                                                                                     |
| `pnpm verify`           | Typecheck and lint passed. 1,272 tests passed in 75 files, plus a separate run of 3 architecture tests. Strict OpenSpec validation passed 21 of 21 items, including `add-contract-deadlines`. OpenAPI and skill checks passed. |
| `pnpm test:coverage`    | 1,272 tests passed in 75 files. The configured scope covers `src/shared` and reports 98.45% statements (318/323) and 95.5% branches (170/178).                                                                                 |
| `pnpm build`            | Typecheck and TypeScript build exited with code 0.                                                                                                                                                                             |
| `pnpm test:integration` | 151 tests passed in 13 files with Docker, including 10 contract tests covering persistence, concurrent creates, missing references, a linked document, and seed refresh.                                                       |

## Related artifacts

- [Proposal](../../openspec/changes/add-contract-deadlines/proposal.md)
- [Contract deadlines specification](../../openspec/changes/add-contract-deadlines/specs/contract-deadlines/spec.md)
- [Design](../../openspec/changes/add-contract-deadlines/design.md)
- [Tasks](../../openspec/changes/add-contract-deadlines/tasks.md)
- ADR. Not applicable. The helper moves are local, reversible extractions within the existing module dependency direction. They preserve the API and persistence contracts, use the existing dependencies and infrastructure, and preserve the current security and compatibility guarantees. The shared functions resolve duplicate implementation work through the existing shared layer.

## Usage

1. Run `pnpm db:seed` against a development database with `SEED_PASSWORD` configured. Sign in with the seeded `GERENTE` account.
2. Use the session cookie to call `GET /contratos`. To see the seeded `AVISAR` example, filter by `situacao=AVISAR` and the UUID of `C9002`.
3. Send the reviewed term to `POST /contratos` using the published create schema. Use the returned `id` to read it through `GET /contratos/:id`.

## Implementation notes

- `calcularDataLimiteAviso` and its tests moved from `src/modules/triage/` to `src/shared/contracts/`. The contracts service and the triage spike use one implementation of RN-11.
- `toDateOnly` and `toUtcDate` moved from the repository to `src/shared/credit/business-date.ts`. The repository and seed use these functions for PostgreSQL date-only values. The service still uses the Recife date from `businessDate` to classify deadlines.
- The list reads all rows to calculate global counts and lets the frontend paginate the result. Seed dates age with the calendar, so rerun the seed to restore the four development scenarios.
