# Proposal: Clean the legacy history

## Why

DATA-02 measured what is dirty in the three spreadsheets the DistriLux sales team uses today and proposed one cleaning rule per problem; the squad manager confirmed those rules and the real volumes on 2026-11-30. The history load (F11, US-011) still cannot start, because nothing applies the rules yet. DATA-04 (link to the ERP and write to the database) is blocked until the rows that do not depend on the ERP are cleaned, deduplicated, and accounted for, each discard and pending row with its reason (RN-16).

## What changes

- Add pure, tested cleaning functions that apply every DATA-02 rule that does not depend on the ERP: one date format, integer cents (RN-13), portal statuses, client codes and CNPJs in one pattern, installment numbers, the order item total, and stable item numbering.
- Discard, with the reason, total lines, `Estornado` receivables, and receivables issued from 2026-10-01 (the ERP is their source).
- Send to the pending list, with the reason, the rows the rules cannot fix safely: unknown date formats, values written with words, unknown statuses, zero or fractional quantities, order items without a product, clients with neither a code nor a CNPJ, and paid receivables without a payment date.
- Remove duplicates by record key after cleaning, keeping one row per key and marking it as a divergent duplicate when the copies differ in a loaded value.
- Return everything in one `CleanResult` (`clientes`, `pedidos`, `titulos`, `correcoes`, `descartes`, `pendencias`) for DATA-04, without writing to the database.
- Add the `pnpm data:clean -- --input "<folder>"` command, which prints one summary per file with counts only.

## Impact

- Business: DATA-04 receives clean rows and an auditable list of every correction, discard, and pending row; the history loads the same way on every run.
- Database and migrations: none. Nothing is written to the database (DATA-04 writes).
- API and `openapi.json`: none.
- Security and privacy: the spreadsheets stay outside the repository; the command prints counts only, never names, CNPJs, or values; pending rows keep their original cells only in memory.
- Observability: the terminal summary per file (rows read, clean, corrected, discarded, pending, and counts by problem type).
- Documentation: `docs/changes/clean-legacy-history.md` and the usage in it.
- Dependencies: none new; it reuses `read-spreadsheets.ts` and `exceljs`.

## In scope

- `scripts/data/clean-spreadsheets.ts`, `scripts/data/run-cleaning.ts`, their tests with small invented spreadsheets in `scripts/data/tests/`, and the `data:clean` package script.

## Non-goals (DATA-04)

- Linking an order client written by name to the ERP, checking the quantity's unit against the ERP product, flagging quantities 20 times above the product's median, taking the ERP status for receivables that exist in the ERP, and resolving divergent duplicates and receivables without a client with the ERP.
- Writing to the database or calling the ERP.
- Loading the clients file: it is used only to find the ERP client (PRD 7.7).
