## ADDED Requirements

### Requirement: Run the historical load from the three source files

The administrative command `pnpm data:load -- --input "<folder>"` SHALL read and clean the three legacy files using the DATA-03 rules and load accepted history against already synchronized ERP data. It MUST leave the input files unchanged.

#### Scenario: Load an input folder

- **WHEN** an administrator runs the command against a folder with the three expected files and a synchronized database
- **THEN** the command applies the cleaning and ERP matching rules, records the load, and prints the final counts by file and in total

#### Scenario: Invalid input folder

- **WHEN** the input argument or one of the required files or columns is missing
- **THEN** the command exits with a nonzero status, prints a safe diagnostic, and leaves the history unchanged

### Requirement: Resolve the ERP customer and product

The load SHALL use the normalized ERP code or a 14-digit CNPJ for customer lookup. The customer file supplies lookup data only. A row whose code and CNPJ identify different ERP customers MUST be pending. A reference by name SHALL resolve only when exactly one ERP company name matches after normalization. An order item SHALL resolve its product only by ERP product code. Unresolved or ambiguous references MUST go to the pending list with a reason.

#### Scenario: Resolve by strong identifiers

- **WHEN** a cleaned customer row matches one ERP customer through code or CNPJ and its available identifiers do not conflict
- **THEN** the customer row is discarded with the reason "cliente já existe no ERP", ERP customer values stay intact, and a safe lookup from the source row may resolve references in the order and receivable files

#### Scenario: Conflicting customer identifiers

- **WHEN** a customer row's code and CNPJ match different ERP customers
- **THEN** the row is pending with the conflict reason and does not provide a customer mapping

#### Scenario: Conflicting CNPJs for the same legacy customer code

- **WHEN** customer sheet rows use a legacy code absent from the ERP and their CNPJs resolve to different ERP customers
- **THEN** orders and receivables referring to that code become pending with a reason, regardless of the order of the customer sheet rows

#### Scenario: Resolve an order client by one unique name

- **WHEN** an order refers to a name whose normalized form belongs to exactly one ERP customer and its product code matches
- **THEN** the stored order item references both ERP records and retains the original customer name from the order row

#### Scenario: Ambiguous name or unknown product

- **WHEN** the name has zero or multiple normalized ERP matches, or the product code is unknown
- **THEN** the affected row is pending with an explanation and is excluded from the load

### Requirement: Validate order quantities against ERP products

A quantity with a written unit SHALL be accepted only if that unit matches the ERP product unit. A spreadsheet quantity at least 20 times the median for its product SHALL become pending with the reason "quantidade muito acima do usual" when the product has at least 10 cleaned order rows. The load MUST NOT scale down an outlier.

#### Scenario: Unit mismatch

- **WHEN** the quantity includes a different unit from the ERP product
- **THEN** the row is pending with the unit mismatch reason

#### Scenario: Outlier at or above the threshold

- **WHEN** a product has at least 10 cleaned rows and a row's quantity is at least 20 times the product median
- **THEN** the row is pending with the original quantity and the reason "quantidade muito acima do usual"

#### Scenario: Smaller sample or quantity below the threshold

- **WHEN** a product has fewer than 10 cleaned rows or a row is below the outlier threshold, and the row satisfies the other matching rules
- **THEN** that rule does not prevent the row from loading

### Requirement: Give precedence to the ERP

An ERP receivable with the same number and installment MUST remain unchanged, and the spreadsheet row SHALL be discarded with the reason "título já existe no ERP". A spreadsheet receivable with a missing customer SHALL use the customer of an ERP receivable with the same number if that customer is unambiguous. A divergent duplicate SHALL use the authoritative ERP version when there is a corresponding record. Only divergent order items SHALL require an order lookup in the ERP.

#### Scenario: ERP receivable already exists

- **WHEN** ERP and spreadsheet receivables have the same number and installment
- **THEN** the ERP receivable remains unchanged and the spreadsheet row is counted as discarded under "título já existe no ERP"

#### Scenario: Recover a missing receivable customer

- **WHEN** a spreadsheet receivable has no customer and the ERP receivables with the same number identify exactly one customer across their installments
- **THEN** that customer is used for the spreadsheet installment if its own key has no ERP receivable

#### Scenario: No safe receivable customer

- **WHEN** a spreadsheet receivable has no customer and the ERP receivables with that number identify zero or multiple customers
- **THEN** the row is pending with the reason and the original row

#### Scenario: Divergent order item has an ERP version

- **WHEN** DATA-03 marks an order item divergent and the ERP returns a unique item with the same order number and product code
- **THEN** the accepted historical item uses the ERP customer, quantity, and unit price

#### Scenario: Divergent record lacks an ERP version

- **WHEN** a divergent receivable has no corresponding ERP installment or a divergent order has no corresponding ERP order item
- **THEN** the retained spreadsheet row is pending and discarded divergent copies remain traceable to it in the report

### Requirement: Persist repeatable historical results

The load SHALL write order items by order number and line and spreadsheet receivables by number and installment. Spreadsheet receivables SHALL have origin `PLANILHA` and an empty ERP update timestamp. Cancelled order items SHALL remain marked as cancelled for exclusion from sales. Each run SHALL replace the whole spreadsheet history: in the same transaction that writes the accepted rows, it MUST remove every historical order item and every receivable with origin `PLANILHA` before writing the current result. After a completed run, the stored spreadsheet history MUST hold exactly the rows that run counts as loaded. The load MUST preserve ERP receivables even if ERP synchronization is concurrent, and write accepted history in transactional batches.

#### Scenario: Repeat the load against unchanged data

- **WHEN** two runs use the same files and ERP data
- **THEN** the second run has the same reconciliation totals and report detail, creates no duplicate order items or receivables, keeps cancelled flags, and records one separate history-load run

#### Scenario: A loaded row becomes pending on a later run

- **WHEN** a row loaded by an earlier run becomes pending after the files or the ERP data change, for example because a second ERP customer now has the same normalized name
- **THEN** the later run removes the earlier history record and lists the row only as pending

#### Scenario: A later file drops a row

- **WHEN** a later run no longer has an order item or a spreadsheet receivable that an earlier run loaded, so the remaining items of that order get new line numbers
- **THEN** no history record from the earlier run is left over, and the stored history matches the loaded counts of the later run

#### Scenario: ERP receivables survive a replacement

- **WHEN** a run replaces the spreadsheet history
- **THEN** receivables with origin `ERP` stay unchanged

#### Scenario: ERP synchronization writes the same receivable

- **WHEN** ERP synchronization writes a receivable for the same key during the load
- **THEN** the completed operations leave the ERP version for that key

#### Scenario: Technical failure

- **WHEN** an ERP order lookup fails for a reason other than the order being absent, or a database write fails
- **THEN** the command exits unsuccessfully with a safe diagnostic, the failed load leaves no partial history changes and no run record, and the history of the previous completed load stays intact

### Requirement: Reconcile and protect source data

A completed load SHALL write one `CARGA_HISTORICO` run with rows read, errors, pending count, and a JSON report. The report SHALL count read, loaded, corrected, discarded, and pending rows by file and group corrections, discards, and pendings by reason. It MUST account for DATA-03 outcomes. Each discarded or pending row SHALL have the original row and its reason, and each correction SHALL have its type and source row number. Source cells MUST remain in the database report and MUST NOT appear in terminal output or any generated file.

#### Scenario: Balance every file and the overall load

- **WHEN** the command completes with accepted rows, corrections, and discarded or pending rows from cleaning and matching
- **THEN** `lidas = carregadas + descartadas + pendentes` holds per file and in total; corrections are counted separately and blank rows excluded by DATA-03 remain outside the equation

#### Scenario: Retain the original rows privately

- **WHEN** a discard or pending row contains a customer name, identifier, or spreadsheet value
- **THEN** the original cells and reason are available in the database report, and the terminal displays only safe diagnostics and counts
