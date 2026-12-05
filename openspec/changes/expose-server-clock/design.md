## Context

See proposal.md - Why. CORS is configured once for the whole application, so the header applies to every route.

## Goals / Non-Goals

**Goals:** let the browser read the server's `Date` header on every response to an allowed origin.

**Non-Goals:** a precise clock. The header counts whole seconds, which is enough for a 3-minute threshold.

## Decisions

- **Expose the standard `Date` header** instead of adding a time field to the responses. Every response already carries it, so no schema, OpenAPI contract, or route changes, and the portal can measure the offset on any answer. Rejected: a `servidorEm` field in the order (only order reads would carry it, and it changes the contract) and a `GET /hora` endpoint (an extra request, and its own network delay).

## Risks / Trade-offs

- [A later change replaces the exposed headers instead of adding to them] → A test checks that `Date` is exposed.
- [A proxy in front of the API rewrites or drops `Date`] → The portal falls back to the browser's clock, as before this change.

## Migration Plan

Deploy with the API. Rollback removes the header; the portal falls back to the browser's clock.
