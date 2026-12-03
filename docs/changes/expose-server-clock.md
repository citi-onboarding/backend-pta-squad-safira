---
change_id: expose-server-clock
date: 2026-12-03
status: in-progress
owners: [Safira Gomes]
tags: [cors, frontend-support]
related_adrs: []
openspec_change: openspec/changes/expose-server-clock/
---

# Expose the server's clock to the portal

## Objective

Let the web portal read the server's `Date` header, so the 3 minutes an order may stay in `ENVIANDO` count by the server's clock and not by the browser's (FRONT-05).

## Change made

The CORS configuration exposes the `Date` header (`Access-Control-Expose-Headers: Date`) to the allowed origins. The allowed origins, routes, schemas, and cookies do not change.

## Resulting behavior

- A response to an allowed origin carries `Access-Control-Expose-Headers: Date`, and the browser can read its `Date` header.
- A browser whose clock is ahead of or behind the server's no longer sees "O envio está demorando." early or late.

## Impact

- The web portal measures the offset between its clock and the server's on every answer (web-pta-squad-safira PR #21). Without this change it falls back to the browser's clock.
- The mobile app reads no response header and is not affected.
- `openapi.json` does not change: the contract does not describe CORS headers.
- No conflict with the open branches `feat/orderSubmission`, `feat/orderSubmissionImpl`, and `feat/churnDataset` (checked with `git merge-tree` on 2026-12-03).

## Validations executed

2026-12-03, Node 22.22:

- Red: `pnpm exec vitest run src/app/create-app.test.ts`: 1 failed, 9 passed. Green: 10 passed.
- `pnpm verify`: 964 unit tests and 3 architecture tests passed, typecheck and lint clean, `openspec validate --all --strict` 17 passed.
- `pnpm test:coverage`: 964 passed, 99% statements, 95.06% branches.
- `pnpm build`: passed.
- `openspec validate expose-server-clock --strict`: valid.

## Related artifacts

- Proposal: `openspec/changes/expose-server-clock/proposal.md`
- Specification: `openspec/changes/expose-server-clock/specs/backend-foundation/spec.md`
- Design: `openspec/changes/expose-server-clock/design.md`
- Tasks: `openspec/changes/expose-server-clock/tasks.md`
- ADR: Not applicable (a local, reversible configuration change).

## Usage

A browser client reads `response.headers.get("Date")` on any answer from the API.

## Implementation notes

The header counts whole seconds. A proxy that drops or rewrites `Date` makes the portal fall back to the browser's clock.
