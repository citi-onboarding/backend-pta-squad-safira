## 1. SDD

- [x] 1.1 Specify both response fields, submission precedence, renewal and reconciliation.
- [x] 1.2 Obtain confirmation before starting contract Red.

## 2. Red

- [x] 2.1 Write isolated schema and generated OpenAPI tests for both required nullable dates, including missing and malformed values.
- [x] 2.2 Write contract tests for the published 422 variant, required non-null date, submission refusal example and documented precedence and recovery behavior.
- [x] 2.3 Run focused tests, report actual failures and obtain confirmation before Green.

## 3. Green

- [x] 3.1 Update customer and order schemas, Problem Details registration and response documentation. Regenerate openapi.json from the schemas.
- [x] 3.2 Run focused tests, report the results and obtain confirmation before Refactor.

## 4. Refactor

- [x] 4.1 Review schema reuse, examples and generated diff. Rerun focused tests.

## 5. Consolidation

- [x] 5.1 Run format:check, verify, typecheck, test:coverage, test:integration with Docker, build and strict OpenSpec validation. Record actual results.
- [x] 5.2 Prepare the contract handoff with implementation and rollout dependencies. Keep the change open pending explicit archive confirmation.
- [x] 5.3 In the subsequent implementation PR, test each behavioral scenario with isolated data, including both initial statuses, ERP calls, history and renewal. Implement the shared decision for all four consumers, move the seed with its tests and repository references in a separate logical commit, and verify the UI in the web delivery.

## 6. PR 64 review

- [x] 6.1 Align the specification with submission history and English Problem Details. Write and run failing contract tests.
- [x] 6.2 Correct the example, OpenAPI description and generated document after Red approval.
- [x] 6.3 Review the tests after Green approval and run the five requested gates in order.

## 7. PM review of PR #64

- [x] 7.1 Describe in design.md how the contract check is separated from the credit block in `conferirCredito`, and add the scenario "expiry takes precedence over insufficient credit".
- [x] 7.2 Add the scenario for an order from ERRO_DE_ENVIO that a complete reconciliation did not find (RASCUNHO with a new `chaveEnvio`, as PRODUTO_INDISPONIVEL), and document it in the 422 description.
- [x] 7.3 Add the automatic renewal scenario and record the PM decision in design.md.
- [x] 7.4 Write ADR-0011 for the shared rule and the breaking contract, and update the ADR index.
- [x] 7.5 Rename the problem type to `order-contract-expired`, stop redeclaring `type`, describe `contratoVencidoEm` in the 422, and move the schema tests out of the published document suite.
- [x] 7.6 In PR #65, implement and test the separated contract check and the ERRO_DE_ENVIO scenario.
