## Why

A follow-up of the PM review of web #46 (S3T19): the triage screen shows the order total at the document's prices, but an item that joins repeated lines has one printed price from the server (the first that differs from the ERP), not the price of each line. The screen therefore leaves summed items out of that total. The model already reads each line's quantity and price; the review drops them when it joins the lines.

## What Changes

- Each reviewed order item carries `linhas`: the printed text, quantity, unit and printed price of each document line it came from. Additive: the other fields keep their meaning.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `document-triage`: the reviewed order items carry their document lines.

## Impact

- API: `TriageResult.pedido.itens[].linhas`, a new required field. The web's strict schema must accept it before this reaches production; the web change accepts it as optional, so the release order does not matter.
- `src/modules/triage/order-review.ts` and `triage.schemas.ts`; `openapi.json` regenerated. No migration: `pedido` is computed from the stored proposal on every read.
