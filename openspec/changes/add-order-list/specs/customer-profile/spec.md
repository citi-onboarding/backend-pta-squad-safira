## MODIFIED Requirements

### Requirement: Data freshness and last order

The system SHALL show the end time of the last complete client sync and of the last complete receivables sync, or nothing when no such sync has finished (US-002). A complete sync ended `SUCESSO` or `PARCIAL`, the same rule the sync status uses: it read every page, and the portal holds the ERP data except the skipped items its report lists. The system SHALL show the date of the client's last order as the latest issue date of the client's receivables, from any origin, ERP or spreadsheet (RN-17), or nothing when the client has no receivable.

#### Scenario: Successful syncs recorded

- **WHEN** a client sync and a receivables sync have finished successfully
- **THEN** the profile shows the end time of the latest successful run of each

#### Scenario: Failed sync after a successful one

- **WHEN** the latest client sync failed and an earlier one finished successfully
- **THEN** the profile shows the end time of the earlier successful run

#### Scenario: Partial sync after a successful one

- **WHEN** the latest receivables sync ended `PARCIAL` and an earlier one ended `SUCESSO`
- **THEN** the profile shows the end time of the `PARCIAL` run

#### Scenario: No sync yet

- **WHEN** no client or receivables sync has finished successfully
- **THEN** the profile shows no sync time

#### Scenario: Last order from receivables of both origins

- **WHEN** a client has a spreadsheet receivable issued on 2026-09-10, before the RN-17 cutoff, and an ERP receivable issued on 2026-11-20
- **THEN** the date of the last order is 2026-11-20

#### Scenario: Last order not available yet

- **WHEN** a user opens a client with no receivable
- **THEN** the date of the last order is empty
