## Context

This change builds on [DATA-03 cleaning](../clean-legacy-history/design.md), the
existing history models, and the customer, product, and receivable sync. The
spreadsheet conditions and persisted outcomes are in the
[capability delta](specs/historical-data-load/spec.md).

## Goals / Non-Goals

- Reuse the spreadsheet reader, cleaner, ERP client, and database factory.
- Keep matching testable independently of the command, database, and ERP transport.
- Run on existing deployments without a schema migration or an HTTP contract change.

## Decisions

1. **Use an ERP snapshot of the local reference data.** Read the customer IDs, codes,
   CNPJs and company names, the product IDs, codes and units, and the relevant ERP
   receivables. Normalize names by case, accents, and whitespace, and require a
   single match. Use customer-sheet code aliases only when the sheet row has a
   safe ERP match and the alias is unambiguous. Use the valid lookup rows
   available before DATA-03 groups duplicates to detect different ERP customers
   for the same legacy code. Use the deduplicated rows for customer-file counts.
   Direct code and CNPJ evidence outrank names. A conflicting pair is unsafe. Preserve the original name as
   read from the order row when a name matched. Loading the lookup sheet as
   customer master data would overwrite the system of record.
2. **Use a fixed quantity sample.** Calculate the ordinary median, averaging the
   two middle values for an even sample, from the deduplicated DATA-03 order rows
   grouped by normalized product code. Ignore case and surrounding whitespace
   when comparing written units. Use ERP quantities for authoritative divergent
   items and apply the outlier rule to quantities sourced from the spreadsheet.
   A sample derived from previously loaded orders would make the first and second
   run differ.
3. **Look up ERP order details only for divergent candidates.** Reuse
   `ErpClient.consultarPedido` through an injected dependency and look up each
   distinct eligible order number once per run, before writing. Require the
   returned number and a unique product match. Treat a missing order or product as
   unresolved and stop on an ERP operational failure. The ERP supplies quantity,
   unit price, and customer for a resolved divergence. The spreadsheet supplies
   the historical date, line, salesperson label, original customer name, and
   cancellation flag. A portal draft or an ERP receivable's order number does not
   establish an authoritative ERP order item.
4. **Commit in bounded write batches with the report.** Use the existing unique
   keys `(numero, linha)` and `(numero, parcela)`. Start the write transaction by
   removing every `PedidoHistorico` row and every `Titulo` with origin
   `PLANILHA`, then insert the current result. `PedidoHistorico` has no origin
   column and only this load writes it, and no table references either model,
   so the removal cannot cascade. Protect ERP receivables at write time with an
   insert that skips a key already held by an ERP receivable. When an ERP row
   wins during a concurrent write, count the affected source row as discarded. Keep preflight file reads and ERP calls outside the
   write transaction, and commit accepted history and the completed run record
   together. Independently committed chunks would leave an incomplete run after a
   later failure.
5. **Build the report from original source references.** Use DATA-03 results to
   classify every nonblank row. Read the original cells from the in-memory
   spreadsheet representation by file and row number and encode dates as JSON
   strings. Record the references between divergent copies and the retained row.
   Report distinct corrected rows, correction types, and issue counts, and verify
   totals before commit. Keep terminal errors generic or limited to known input
   diagnostics. Publishing the report to terminal output or a generated file
   would expose customer data.

## Risks / Trade-offs

- A database without the synchronized ERP reference data yields unresolved rows.
  Run a full ERP sync before the load and check the aggregate reconciliation.
- The report includes original source cells. Keep it in the existing database
  report field, outside the ERP sync listing and application logs.
- A new input can change spreadsheet row ordering. Repeatability is defined for
  the same source files and the same ERP data, using the stable line numbering
  already defined by DATA-03.
- Each run replaces the whole spreadsheet history. An upsert-only load kept a
  row that later became pending, against US-011, and left the last line of an
  order orphaned when an earlier item disappeared, which counted it twice
  (RN-17). The project manager decided on 2026-12-03, in the PR #35 review, that
  each load deletes the spreadsheet history and writes the current result in the
  same transaction. A failed run rolls the deletion back, so the previous load
  stays intact. ERP receivables are never removed.

## Migration Plan

1. Deploy the existing schema and synchronize clients, products, and receivables.
2. Run the load against the intended database using the original source folder.
3. Verify the summary per file and the persisted run. Repeat the command to
   confirm unchanged historical row counts. A later run with changed files or
   ERP data replaces the earlier spreadsheet history.

No schema migration is needed. To stop future loads, remove the command from
operations. Accepted historical rows are retained under the existing data
retention policy.

## ADR

The design uses the existing ERP integration, uniqueness constraints, and
private report storage. It introduces no new architectural boundary or shared
policy, so a new ADR is not needed.
