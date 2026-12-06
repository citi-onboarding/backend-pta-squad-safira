## Why

The sales manager tracks supply contracts in a folder and has already missed renewal notice deadlines. BACK-11 gives the manager a place to save reviewed contracts and see which ones need attention, and gives FRONT-07 and FRONT-09 a contract to mock while implementation proceeds.

## What Changes

- Add `GET /contratos` with notice status and days until the deadline per contract, optional status and client filters, and unfiltered counts by status.
- Add `GET /contratos/:id` for full contract details and `POST /contratos` to save a reviewed contract with a server-calculated notice deadline (US-020, US-021, RN-10, RN-11, RN-19).
- Restrict all three operations to authenticated users with the `GERENTE` role, as required by PRD 4.2.
- Publish the schemas and generated OpenAPI contract first. Deliver the working routes in a second pull request stacked on the first.
- Seed four synthetic contracts that exercise the four notice statuses when the seed runs.

## Capabilities

### New Capabilities

- `contract-deadlines`: save reviewed contracts and let the sales manager list and inspect them with their current notice status.

### Modified Capabilities

None.

## Impact

- Business. The manager can prioritize notices by deadline, and the dashboard can show totals across all contracts.
- API. Three new operations under `/contratos` and their request, response, and error contracts in `openapi.json`.
- Database. Use the existing `Contrato`, client, and document relations and the unique contract number. No schema change or migration is needed.
- Security. Reuse session authentication and manager-only authorization. Examples, tests, and seed data use fictional contracts and clients.
- Observability. Use the existing Problem Details handler and request IDs. The change introduces no log events.
- Documentation. Publish the OpenAPI contract for FRONT-07 and FRONT-09, then add a change summary and include FRONT-07, FRONT-09, IA-04, S3T15, and BACK-12 in the handoff, noting the shared helper path for IA-04.

## In scope

- Contract listing, detail, and creation, including the Recife-date notice rules.
- Shared notice deadline calculation, OpenAPI publication, and unit, HTTP, and PostgreSQL verification.
- Synthetic seed contracts for all four statuses.

## Non-goals

- A notice list or marking a notice as handled (BACK-12, US-022).
- Mobile notices (MOB-03).
- Editing or deleting a saved contract.
- Uploading the contract PDF (IA-02) or connecting an agent proposal to the review form (IA-04).
