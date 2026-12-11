## Context

S3T01 classifies each contract separately. A customer can have several contracts. S3T03 can identify a customer during document triage. The manager-only contracts list is unsuitable for a salesperson's workflow.

## Goals / Non-Goals

Publish the customer-level result and submission failure first. The stacked implementation will share one server decision across profile, order detail, submission service and triage. Preserve individual contract status, credit policy, order statuses and existing portfolio permissions. Exception approval is outside S3T15.

## Decisions

1. Use a calendar date or null. A boolean would lose the date required by the banner. Evaluate the latest contract end against Recife's business date. A registered future renewal immediately clears expiry.
2. Add the result to the two existing detail representations. Opening contract-list access would unnecessarily expose other customers' information. In implementation each repository reads contract dates in one query. The shared decision and the submission service own the business rule.
3. Extend the existing 422 Problem Details union with a distinct code, a required date and the standard English detail explaining renewal. Clients select the banner by code and refetch the order after refusal.
4. Apply the refusal only on a fresh submission decision. Preserve successful idempotent replay and ERP reconciliation: an order already in ENVIADO_AO_ERP, or found by reconciliation, returns before the contract is checked. Check active customer first, contract second and credit third. Follow the inactive-customer path for history: retain both transitions of the attempt and add no separate refusal entry. After inconclusive reconciliation the final transition records "Contrato vencido; o envio anterior não pôde ser confirmado no ERP." and the order keeps its original submission key and locked items. An order from ERRO_DE_ENVIO that a complete reconciliation did not find goes to RASCUNHO with a new submission key, the same outcome as PRODUTO_INDISPONIVEL, because its items are locked in ERRO_DE_ENVIO and the salesperson must be able to keep editing it while the renewal is registered (PM review of PR #64).
5. Separate the contract check from the credit block. Today `OrdersService.conferirCredito` reads the ERP customer status, computes credit and writes BLOQUEADO_POR_CREDITO itself (`writeCreditBlock = true`). The implementation keeps one ERP customer read and splits the method into ordered steps: (a) the ERP customer status, which returns the CLIENTE_NAO_ATIVO result; (b) the contract check, which reads the customer's contract end dates and, when the shared rule returns a date, returns a `CONTRATO_VENCIDO` result carrying `contratoVencidoEm`; (c) only then the credit computation and, on CREDITO_INSUFICIENTE, the conditional BLOQUEADO_POR_CREDITO write. Steps (a) and (b) return before any credit read or write, so an expired customer with insufficient credit is never blocked for credit and the submission restores the previous status. `submitOrder` maps the `CONTRATO_VENCIDO` result to the 422 and finishes the submission like CLIENTE_NAO_ATIVO, except for the ERRO_DE_ENVIO case in decision 4.
6. Keep the per-contract rule of S3T01 for automatic renewal. A contract with automatic renewal counts as ended after its `fim`. The DistriLux answer of 08/12 says the Commercial team registers the renewal in the portal, and that registration is what releases submission (PM decision on PR #64).
7. Put the customer-level rule in `src/shared/contracts/expired-contract.ts`, next to the S3T01 notice-date rule. Each consumer module (customers, orders, triage) reads the `Contrato` end dates with one query of its own repository and calls the shared function; no module imports the contracts module. See ADR-0011.
8. Separate the contract and implementation deliveries. Keep the C9001-to-C9006 seed move, its test and S3T01 repository text in a dedicated implementation commit. Use isolated fixtures for new tests.

## Risks / Trade-offs

The contract PR publishes the 422 before the server returns it. PR #65 (implementation) is merged into PR #64 before PR #64 reaches `develop`, so `develop` never documents a refusal the server does not make. Required fields can break strict consumers or producers during rollout. Publish the schema and generated examples first and coordinate runtime rollout with consumers. The contract-only PR must not deploy a response validator that rejects the existing producer before the stacked implementation is ready.

## Business date in triage

Triage receives the business date in America/Recife from the clock injected into the triage service (`now`, the current time by default), the same way the customer and order services do, so the expiry alert agrees with the profile and the order on the same day.
