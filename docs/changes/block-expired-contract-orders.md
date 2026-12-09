---
change_id: block-expired-contract-orders
date: 2026-12-09
status: in-progress
owners: [gabrielfa-cin, safiragomes]
tags: [contracts, orders, customers, triage, api, s3t15]
related_adrs: [ADR-0011]
openspec_change: openspec/changes/block-expired-contract-orders/
---

# Block order submission for customers with an expired contract (S3T15)

## Objective

Apply the DistriLux answer to questions 3 and 4 (2026-12-08): block the order of a customer whose contract has expired, warn the salesperson, and let the registered renewal release submission with no other action.

## Change made

- `contratoVencidoEm` (ISO date or null) on `GET /clientes/{id}` and on `cliente` of `GET /pedidos/{id}`.
- New 422 on `POST /pedidos/{id}/enviar`: `codigo: CONTRATO_VENCIDO`, type `https://distrilux.dev/problems/order-contract-expired`, required `contratoVencidoEm`.
- One customer-level rule in `src/shared/contracts/expired-contract.ts`, used by the profile, the order detail, the submission and the triage alert (ADR-0011).
- Submission checks the contract after the active customer and before credit, without writing BLOQUEADO_POR_CREDITO.
- Seed: the expired contract `CT-SEED-04` moves to the new customer C9006 (Materiais Belo Jardim S.A.); C9001 has no contract.

## Resulting behavior

- A customer with every contract ended shows the latest end date; with no contract, a contract in force or a registered renewal starting in the future, the field is null.
- A contract with automatic renewal counts as ended after its `fim` until the renewal is registered.
- Submission of an expired customer's order answers 422 `CONTRATO_VENCIDO`, creates nothing in the ERP and restores the previous status (history: `X → ENVIANDO → X`), even with insufficient credit.
- An order from ERRO_DE_ENVIO that a complete reconciliation did not find goes to RASCUNHO with a new `chaveEnvio`; after an inconclusive reconciliation it stays in ERRO_DE_ENVIO with the reason "Contrato vencido; o envio anterior não pôde ser confirmado no ERP."
- Drafts can still be created and edited. After the renewal is registered, the same order goes through credit and the ERP as usual.

## Impact

Breaking for strict API consumers: two required response fields and a new 422 code. The web client ships the banner and the disabled "Enviar" in the same delivery. No migration, no new role, no ERP API change.

## Validations executed

Recorded in PRs #64 and #65: `pnpm format:check`, `pnpm verify` (typecheck, lint, tests, architecture, `openspec validate --all --strict`, OpenAPI check), `pnpm test:coverage`, `pnpm build` and `pnpm test:integration`.

## Related artifacts

- [Proposal](../../openspec/changes/block-expired-contract-orders/proposal.md)
- [Design](../../openspec/changes/block-expired-contract-orders/design.md)
- [Tasks](../../openspec/changes/block-expired-contract-orders/tasks.md)
- Specs: `customer-profile`, `expired-contract-orders`
- [ADR-0011](../adr/0011-shared-customer-contract-expiry-rule.md)

## Usage

Read `contratoVencidoEm` from the customer profile or the order detail to show the banner and disable "Enviar". On a 422, select the message by `codigo` and read the order again.

## Implementation notes

Not applicable.
