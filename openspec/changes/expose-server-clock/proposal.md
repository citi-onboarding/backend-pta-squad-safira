## Why

The portal counts how long an order has been in `ENVIANDO` against the dates of the order history, which the server writes with its own clock. The browser can read the server's clock only from the `Date` header, and a cross-origin response hides that header unless CORS exposes it. Without it the portal falls back to the browser's clock, so a clock a few minutes ahead offers "Tentar de novo" early and a clock behind offers it late (FRONT-05, PR #21 of web-pta-squad-safira).

## What Changes

- Responses to allowed origins expose the `Date` header to the browser through `Access-Control-Expose-Headers`.
- Nothing else changes: no route, schema, status code, cookie, or allowed origin.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `backend-foundation`: adds a requirement that browser clients can read the server's clock.

## Impact

- **Business:** the "O envio está demorando." notice and its "Tentar de novo" appear after 3 minutes by the server's clock, whatever the clock of the salesperson's computer says.
- **API:** one more CORS response header; the OpenAPI contract does not describe CORS headers, so `openapi.json` does not change.
- **Security:** the `Date` header carries only the current time, which every HTTP response already sends; no credential, cookie, or personal data is exposed. The allowed origins do not change.
- **Database migration:** none.
- **Observability:** none.
- **Documentation:** this change and its summary in `docs/changes/expose-server-clock.md`.
- **Clients:** the web portal reads the header (FRONT-05). The mobile app reads no response header and is not affected.

### In scope

- Exposing `Date` to the allowed origins.

### Out of scope

- A time field in a response body, or an endpoint that returns the server's time.
- Exposing any other header, such as `x-request-id` or the rate-limit headers.
