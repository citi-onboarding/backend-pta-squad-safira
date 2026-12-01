## ADDED Requirements

### Requirement: Cleaning command

The cleaning SHALL read `Clientes - Comercial.xlsx`, `Pedidos 2025-2026 - Comercial.xlsx`, and `titulos.csv` from a folder given on the command line, MUST NOT change them, and MUST NOT write to the portal database or to any file. It SHALL print one summary per file with the rows read, blank rows skipped, clean, corrected, discarded, and pending, and the counts by problem type. The summary MUST NOT contain client names, CNPJs, codes, or values.

#### Scenario: Folder with the three files

- **WHEN** the cleaning runs with a folder that contains the three files
- **THEN** it prints one summary per file, and every file keeps the same content as before the run

#### Scenario: Missing folder argument

- **WHEN** the cleaning runs without a folder
- **THEN** it stops with exit code 1 and a message that explains how to pass the folder

#### Scenario: Missing file

- **WHEN** one of the three files is not in the folder
- **THEN** it stops with exit code 1 and a message naming the missing file

#### Scenario: No client data in the summary

- **WHEN** the cleaning runs on sample files with known client names, CNPJs, codes, and values
- **THEN** none of them appears in the printed summary

### Requirement: Every row accounted for

Every content row SHALL end in exactly one place: clean (with or without corrections), discarded, or pending. For each file, the rows read MUST equal the clean plus the discarded plus the pending rows. Blank rows SHALL NOT be counted as read. Each correction, discard, and pending row SHALL record the file, the original row number, and the reason.

#### Scenario: The count closes

- **WHEN** a sample receivables file has 6 rows: 3 that clean, 1 `Estornado`, 1 with an unknown status, and 1 duplicate
- **THEN** the summary reports 6 read, 3 clean, 2 discarded, and 1 pending

#### Scenario: Blank rows

- **WHEN** the sample clients file has 2 content rows and 1 blank row
- **THEN** the summary reports 2 rows read and 1 blank row skipped

### Requirement: Same files, same result

Running the cleaning again on the same files SHALL give the same result: the same clean rows, `linha` numbers, corrections, discards, and pending rows, in the same order. The cleaning MUST NOT change the rows it receives, so DATA-04 can run it again safely.

#### Scenario: Running twice

- **WHEN** the cleaning runs twice on the same sample files, whose rows in the three files clean, are corrected, are discarded, go to the pending list, and repeat a key
- **THEN** both results are equal, and the sample rows are unchanged

### Requirement: Dates in one format

Every date SHALL be converted to a calendar day in one format. Recognized forms: Excel date cells, `dd/mm/yyyy`, `dd.mm.yyyy`, `dd-mm-yyyy`, `yyyy-mm-dd`, `dd/mm/yy` (year 20yy), and a five-digit Excel serial number (1899-12-30 plus that many days). A date in any other form, or an impossible day, MUST send the row to the pending list.

#### Scenario: Recognized forms

- **WHEN** sample dates are written as an Excel date for 2026-02-03, `03/02/2026`, `03.02.2026`, `03-02-2026`, `2026-02-03`, and `03/02/26`
- **THEN** all of them become 2026-02-03

#### Scenario: Excel serial number

- **WHEN** a sample date is written as `46296`
- **THEN** it becomes 2026-10-01

#### Scenario: Unknown date

- **WHEN** a sample date is written as `31/02/2026` or as `março`
- **THEN** the row goes to the pending list with the reason "unknown date format"

### Requirement: Money in integer cents

Every money value SHALL become integer cents (RN-13): `R$` removed, the minus sign kept whether it comes before or after `R$`, a comma read as the decimal separator with dots before it as thousands separators, and, without a comma, a dot followed by groups of exactly three digits read as a thousands separator and a dot followed by one or two digits read as the decimal point. A value that cannot be read MUST send the row to the pending list with a reason that says why: "missing value" when the cell is empty, "value written with words" when it has letters, and "unreadable value" otherwise (for example, `1.2345` or two commas).

#### Scenario: Thousands dot

- **WHEN** a sample value is `12.000`
- **THEN** it becomes 1,200,000 cents

#### Scenario: Decimal point

- **WHEN** a sample value is `1234.56`
- **THEN** it becomes 123,456 cents

#### Scenario: Currency symbol, comma, and minus sign

- **WHEN** sample values are `R$ 1.234,56` and `-1.234,56`
- **THEN** they become 123,456 and -123,456 cents

#### Scenario: Value with words

- **WHEN** a sample value is `1200 reais`
- **THEN** the row goes to the pending list with the reason "value written with words"

#### Scenario: Minus sign after the currency symbol

- **WHEN** a sample value is `R$ -100`
- **THEN** it becomes -10,000 cents

#### Scenario: Missing value

- **WHEN** a sample receivable has an empty value
- **THEN** the row goes to the pending list with the reason "missing value"

#### Scenario: Unreadable value

- **WHEN** a sample value is `1.2345`
- **THEN** the row goes to the pending list with the reason "unreadable value"

### Requirement: Portal statuses

Statuses SHALL be compared after trimming and ignoring letter case and accents. A receivable status SHALL become `EM_ABERTO`, `VENCIDO`, or `PAGO`; an order status SHALL become `cancelado` true for `Cancelado` and false for `Faturado`. Any other status MUST send the row to the pending list. A receivable with a payment date SHALL become `PAGO`, and a paid receivable without a payment date MUST go to the pending list.

#### Scenario: Spellings of the same status

- **WHEN** sample receivables have the statuses `Pago `, `PAGO`, and `em aberto`, and sample orders have `faturado ` and `CANCELADO`
- **THEN** they become `PAGO`, `PAGO`, `EM_ABERTO`, `cancelado` false, and `cancelado` true, each recorded as a corrected status

#### Scenario: Unknown status

- **WHEN** a sample receivable has the status `Quitado`
- **THEN** the row goes to the pending list with the reason "unknown status"

#### Scenario: Outdated status

- **WHEN** a sample receivable `Em aberto` has a payment date, and another `Pago` has none
- **THEN** the first becomes `PAGO` with the correction "outdated status", and the second goes to the pending list with the reason "paid without payment date"

### Requirement: Client codes, CNPJ, and installments in one pattern

A client code SHALL be trimmed, written with a capital letter, and padded to 4 digits. Only `C` SHALL be accepted as the letter (every real code starts with it); a code with any other letter MUST send the row to the pending list with the reason "invalid client code", in the orders file too, instead of being kept as a client name. A CNPJ SHALL become 14 digits, adding the leading zeros an Excel number loses; any other number of digits MUST send the row to the pending list. A client with neither a code nor a CNPJ MUST go to the pending list. An installment SHALL be the number before `/` or `de`.

#### Scenario: Client codes

- **WHEN** sample codes are `c0012`, `C012`, and ` C0012`
- **THEN** all of them become `C0012`

#### Scenario: Code with another letter

- **WHEN** a sample client, a sample order item, and a sample receivable have the client code `x12`
- **THEN** each row goes to the pending list with the reason "invalid client code", and the order item does not keep `x12` as a client name

#### Scenario: CNPJ

- **WHEN** sample CNPJs are `11.222.333/0001-81`, the text `11222333000181`, and the number `1222333000181`
- **THEN** they become `11222333000181`, `11222333000181`, and `01222333000181`

#### Scenario: Client without code or CNPJ

- **WHEN** a sample client has a name but neither a code nor a CNPJ
- **THEN** the row goes to the pending list with the reason "client without code or CNPJ"

#### Scenario: Installments

- **WHEN** sample installments are `1/2`, `10/12`, and `1 de 2`
- **THEN** they become 1, 10, and 1

### Requirement: Discards with a reason

The cleaning SHALL discard, recording the reason (RN-16), total lines ("total line"), `Estornado` receivables ("reversed receivable"), and receivables issued from 2026-10-01 ("ERP is the source"). Discarded rows MUST NOT appear among the clean rows.

#### Scenario: Total line

- **WHEN** the sample clients file has a row whose first filled cell is `TOTAL`
- **THEN** it is discarded with the reason "total line"

#### Scenario: Reversed receivable

- **WHEN** a sample receivable has the status `Estornado` and a negative value
- **THEN** it is discarded with the reason "reversed receivable"

#### Scenario: Receivable from the ERP period

- **WHEN** sample receivables are issued on 2026-09-30 and 2026-10-01
- **THEN** the first stays and the second is discarded with the reason "ERP is the source"

### Requirement: Order items

An order item SHALL have a positive whole quantity; a quantity written with a unit (for example, `10 cx`) SHALL keep the number and the unit as written, and a zero or fractional quantity MUST send the row to the pending list. An item without a product MUST go to the pending list. The item total SHALL be the quantity times the unit price in cents. Each item SHALL get its position in the order (`linha`), after duplicates are removed and ordered by the original row number, so the same files always produce the same numbers.

#### Scenario: Quantities

- **WHEN** sample quantities are `12,0`, `10 cx`, `0`, and `2,5`
- **THEN** the first two become 12 and 10 (the second keeping the unit `cx`), and the last two go to the pending list with the reason "zero or fractional quantity"

#### Scenario: Total in cents

- **WHEN** a sample item has quantity 3 and unit price 12.5
- **THEN** its total is 3,750 cents

#### Scenario: Stable item numbering

- **WHEN** a sample order has 3 items and the second is a duplicate of the first
- **THEN** the remaining items get `linha` 1 and 2, and running the cleaning again gives the same numbers

### Requirement: Duplicates removed by key

After cleaning, the cleaning SHALL keep one clean row per key: a client by normalized code or 14-digit CNPJ, an order item by order number and product, and a receivable by `id_titulo` and installment number. The first row is kept. Copies equal in the compared values (quantity and unit price for items, value for receivables) SHALL be discarded with the reason "duplicate"; when the copies differ, the kept row SHALL be marked as a divergent duplicate and the other copies discarded with the reason "divergent duplicate". A "divergent duplicate" discard SHALL carry the file and row of the kept row (`duplicataDe`) and its own original cells, kept in memory only like the cells of a pending row, so DATA-04 still has both versions when the ERP does not have the record.

#### Scenario: Equal duplicate

- **WHEN** two sample receivables have the same `id_titulo`, the installments `1/2` and `1 de 2`, and the values `1.234,56` and `1234.56`
- **THEN** the first is kept, not marked as divergent, and the second is discarded with the reason "duplicate"

#### Scenario: Divergent duplicate

- **WHEN** two sample order items have the same order number and product and different quantities
- **THEN** the first is kept and marked as a divergent duplicate, and the second is discarded with the reason "divergent duplicate"

#### Scenario: Divergent duplicate keeps the discarded version

- **WHEN** two sample receivables have the same `id_titulo` and installment and different values
- **THEN** the second is discarded with the reason "divergent duplicate", the file and row of the first as `duplicataDe`, and its own original cells, including its value

#### Scenario: Repeated client

- **WHEN** two sample clients have different codes but the same CNPJ, one masked and one as digits
- **THEN** the first is kept and the second is discarded with the reason "duplicate"
