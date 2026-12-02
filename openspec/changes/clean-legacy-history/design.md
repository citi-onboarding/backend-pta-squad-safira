# Design: Clean the legacy history

See `proposal.md` for the motivation and `specs/historical-data-load/spec.md` for the required behavior. The rules come from `docs/data/diagnostico-planilhas.md` (DATA-02), confirmed by the squad manager on 2026-11-30, and follow US-011 (criteria 1, 2, 5, and 7), RN-13, RN-16, and PRD 7.4.

## Code organization

All under `scripts/data/`, outside `src/`, importing nothing from `src/modules`:

- `clean-spreadsheets.ts`: pure functions, one per rule (date, money, status, client code, CNPJ, installment, quantity), and `cleanSpreadsheets(sheets): CleanResult`, which applies them to the rows returned by `readSpreadsheets`. It never reads files, prints, or writes.
- `run-cleaning.ts`: the `pnpm data:clean -- --input "<folder>"` command (run with `node --import tsx`, like `data:diagnose`). It reads the folder, calls `cleanSpreadsheets`, and prints the summary. It does not read `.env`, so it does not import `dotenv/config`.
- Tests in `scripts/data/tests/clean-spreadsheets.test.ts` (rules and `cleanSpreadsheets`) and `run-cleaning.test.ts` (command), with invented rows added to `spreadsheet-fixtures.ts`.

DATA-04 imports `cleanSpreadsheets` and the `CleanResult` type.

## Processing order

The cleaning is a pure function of the files: it never changes the rows it receives and has no dependency on the clock or on random values, so the same files always give the same `CleanResult` (checked by a test that runs it twice on rows of all three files).

For each row of each file: read → clean each field → discard or send to the pending list → remove duplicates among the clean rows → number the order items. Details:

1. Blank rows are skipped and are not counted as read.
2. Discards come first: a total line, an `Estornado` receivable, and a receivable issued from 2026-10-01. A receivable whose issue date cannot be read goes to the pending list, because it is unknown whether the ERP is its source.
3. A row with at least one field that cannot be cleaned goes to the pending list once, with all its reasons.
4. Duplicates are compared only among clean rows, by key, after cleaning.
5. `linha` is numbered after duplicates are removed.

Every row ends in exactly one place: clean (with or without corrections), discarded, or pending. "Corrected" is a subset of clean. So, per file, read = clean + discarded + pending.

## Decisions the task does not fix (safest option)

1. **Blank rows** (9 in the clients file) are not counted as read; the summary shows them on a separate line, so the count still matches the diagnosis (129 content rows).
2. **Repeated clients** (6 rows): two client rows are the same client when they share the normalized code or the 14-digit CNPJ, as the diagnosis proposes. The first row is kept; the others are discarded as duplicates.
3. **Divergent duplicates in the count:** the kept row counts as clean and is marked `divergente`; the other copies count as discarded with the reason "divergent duplicate". DATA-04 takes the ERP version when it exists, otherwise sends the record to the pending list. So that pending record still shows both versions, each "divergent duplicate" discard carries `duplicataDe` (file and row of the kept row) and its original cells, in memory only, like `Pendencia.celulas` (squad manager's review of PR #27, 2026-12-01; 9 receivables in the real files).

## Rules

### Dates

Output: ISO day text `yyyy-mm-dd` (no time or time zone), the same for every file.

- Excel date cell: its UTC day.
- Text `dd/mm/yyyy`, `dd.mm.yyyy`, `dd-mm-yyyy`, `yyyy-mm-dd`: read as written, rejecting impossible days (for example, 31/02).
- Text `dd/mm/yy`: the year is 20yy.
- Text with five digits: an Excel serial number, 1899-12-30 plus that many days (`46296` is 2026-10-01).
- Anything else: pending, reason "unknown date format".
- Correction "dates in different formats" when the date is not in the file's usual form (an Excel date cell in the orders file, `dd/mm/yyyy` in `titulos.csv`), as the diagnosis counts it.

### Money

Output: integer cents (RN-13), never a float.

- Number cell: `Math.round(value * 100)` (the real prices have at most two decimals; the float noise is below 1e-10).
- Text: trim, remove `R$`, keep the minus sign, before or after `R$` (`-R$ 100` and `R$ -100` are both -10,000 cents). A comma is the decimal separator, and dots before it separate thousands. Without a comma, a dot followed by groups of exactly three digits separates thousands (`12.000` is 1,200,000 cents), and a dot followed by one or two digits is the decimal point (`1234.56` is 123,456 cents). Digits are turned into cents with integer arithmetic, never through a float.
- Anything else goes to the pending list, with the reason that helps whoever sorts it: "missing value" for an empty cell, "value written with words" when the text has letters, and "unreadable value" for anything else (`1.2345`, two commas). The real files have 0 rows with these reasons; before the review, an empty or unreadable value was reported as "value written with words", which was misleading (squad manager's review of PR #27).
- Corrections: "values with a decimal comma", "values written with a dot", and "currency symbol removed".

### Statuses

Compared after trimming, ignoring letter case and accents, and collapsing spaces:

- Receivables: `pago` → `PAGO`, `em aberto` → `EM_ABERTO`, `vencido` → `VENCIDO`, `estornado` → discarded. Anything else: pending, reason "unknown status".
- Orders: `cancelado` → `cancelado: true`, `faturado` → `cancelado: false`. Anything else: pending.
- Correction "status written in different ways" when the text is not exactly `Pago`, `Em aberto`, `Vencido`, `Faturado`, or `Cancelado`.
- `VENCIDO` and `EM_ABERTO` are kept as written: comparing with today's date would change the result from day to day.

### Outdated receivable status

Applied to every receivable; DATA-04 replaces it with the ERP status when the receivable exists in the ERP.

- A payment date with another status → `PAGO`, correction "outdated status".
- `PAGO` without a payment date → pending, reason "paid without payment date".

### Client codes and CNPJ

- Code: trim, capital letter, and the digits padded with zeros to 4 (`c0012`, `C012`, ` C0012` → `C0012`; the real codes have one letter and four digits). Correction "client codes out of pattern" when it changes.
- In the orders file, a `Cliente` cell with the code pattern is normalized; any other text is kept trimmed as the client name, for DATA-04 to link by name.
- A receivable without `id_cliente` stays clean with no client code; DATA-04 uses the ERP receivable or sends it to the pending list.
- CNPJ: digits only, padded with zeros to 14 when an Excel number lost them. Correction "CNPJ in different formats" when it is not written masked (`99.999.999/9999-99`, the usual form), as the diagnosis counts it. Any other number of digits: pending, reason "invalid CNPJ".
- A client with neither a code nor a CNPJ: pending, reason "client without code or CNPJ".
- A code that is not one letter followed by digits: pending, reason "invalid client code".
- The letter must be `C` (review of the pull request, Gabriel): every code-shaped value in the real files starts with `C` (122 in the clients file, 14,930 in the orders file, 8,277 in the receivables file, counted without printing values). A code with another letter (`x12`) is a typo: pending, reason "invalid client code", here instead of in DATA-04. In the orders file, a `Cliente` cell with the code pattern and another letter also goes to the pending list; it is not kept as a client name.

### Installments

The number before `/` or `de` (`1/2`, `10/12`, `1 de 2` → 1, 10, 1). Anything else: pending.

### Quantities

- Positive whole number cell: kept.
- Text with a decimal comma and only zeros after it (`12,0`): the whole number, correction "values with a decimal comma".
- Text with a number and a unit (`10 cx`): the number, and the unit as written (`unidadeEscrita`) for DATA-04 to check against the ERP product; correction "quantity written with a unit".
- Zero, negative, or fractional: pending, reason "zero or fractional quantity".
- An order item without `Produto`: pending, reason "item without product".

### Order total and numbering

- `totalCentavos` = `quantidade` × `precoUnitarioCentavos` (the `Total` column is a formula without a saved value).
- `linha`: position of the item inside its order after duplicates are removed, ordered by the original row number, starting at 1. The same files always give the same numbers, so `numero + linha` is stable (RN-16).

### Duplicates

| File    | Key                                | Compared values                  |
| ------- | ---------------------------------- | -------------------------------- |
| Clients | normalized code or 14-digit CNPJ   | none (the file is lookup only)   |
| Orders  | `Nº Pedido` + normalized `Produto` | quantity and unit price in cents |
| Titulos | `id_titulo` + installment number   | value in cents                   |

The first row by row number is kept. Copies that are equal in the compared values are discarded with the reason "duplicate"; when any copy differs, the kept row is marked `divergente` and the others are discarded with the reason "divergent duplicate". A "divergent duplicate" discard also carries `duplicataDe` and `celulas` (see decision 3); "duplicate" discards do not, because the kept row already has the same values.

### Other pending reasons

Required values the diagnosis found complete, checked so a changed file fails safely: "missing order number", "missing receivable number", "item without client", and "unknown installment".

## Output

```ts
interface CleanResult {
  clientes: ClienteLimpo[]; // codigo | null, cnpj | null, nome
  pedidos: PedidoItemLimpo[]; // numero, linha, data, clienteCodigo | null, clienteNome | null, vendedorNome, produto, quantidade, unidadeEscrita | null, precoUnitarioCentavos, totalCentavos, cancelado, divergente
  titulos: TituloLimpo[]; // numero, clienteCodigo | null, pedidoErp, parcela, valorCentavos, emissao, vencimento, pagamento | null, status, divergente
  correcoes: Correcao[]; // file, row, problem
  descartes: Descarte[]; // file, row, reason; a "divergent duplicate" also has duplicataDe (file and row of the kept row) and original cells (in memory only)
  pendencias: Pendencia[]; // file, row, reasons, original cells (in memory only)
}
```

Every clean row also keeps its file and original row number, so DATA-04 can report them.

## Terminal summary

One block per file: rows read, blank rows skipped, clean, corrected, discarded, and pending, then counts by correction problem, discard reason, and pending reason. Counts only: no names, CNPJs, codes, or values are printed, and nothing is written to a file. The command fails with exit code 1 when the per-file count does not close (read ≠ clean + discarded + pending), so a rule that loses a row cannot pass unnoticed.

## Real files (checked without printing values)

- Receivable statuses: 13 spellings of `Pago`, `Em aberto`, `Vencido`, and `Estornado`, all covered by the rules.
- Order statuses: 6 spellings of `Faturado` and `Cancelado`.
- Text quantities: 152 with `,0` and 156 with a unit, all matching the `Un` column (DATA-04 checks them against the ERP).
- Client codes: one letter and 4 digits (40 receivables with 3 digits, 28 with a leading space).

## Rejected alternatives

- pandas or another language: the task asks for TypeScript in `scripts/data/`, reusing `read-spreadsheets.ts`.
- Writing a cleaned CSV: it would put client data in a file that could be committed; DATA-04 calls `cleanSpreadsheets` in memory.
- Dividing quantities or guessing values written with words: the diagnosis forbids guessing (they go to the pending list).

## Risks

- [A rule loses or duplicates a row] → the per-file count must close, and the command fails when it does not.
- [Client data in the terminal or in Git] → the summary prints counts only, and a test checks that invented names, CNPJs, and values never appear in it.

## ADR

Not applicable: a local command with reversible rules and no cross-cutting decision.
