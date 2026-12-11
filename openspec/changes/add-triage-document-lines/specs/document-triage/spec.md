## ADDED Requirements

### Requirement: Document lines of each reviewed order item

Each item of `pedido.itens` SHALL carry `linhas`, the document lines it came from, in the document's order: one for a single line, and one per printed line for an item that joins repeated lines. Each line SHALL have `trecho` (the line as printed), `quantidade` (the quantity the model read, which may be fractional, as a number), `unidadeNoDocumento` (or null), and `precoNoDocumentoCentavos` (the printed unit price in integer cents, or null). `linhas` SHALL have as many entries as `trechos`, with the same texts in the same order. The existing `quantidade`, `unidadeNoDocumento` and `precoNoDocumentoCentavos` of the item SHALL keep their meaning, so a client that reads only them works as before.

#### Scenario: Summed item keeps each line's price

- **WHEN** a purchase order lists the same product on three lines with 2 units each, printed at 10,00, 9,00 and 8,50
- **THEN** the item is `CONFIRMAR_SOMA` with quantity 6, and `linhas` holds the three lines with quantity 2 and prices 1000, 900 and 850 cents

#### Scenario: Single line

- **WHEN** a product appears on one line
- **THEN** `linhas` holds that one line with its quantity, unit and printed price
