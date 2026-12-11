## MODIFIED Requirements

### Requirement: Churn-risk counts

The weekly summary SHALL count the clients in the high (`ALTO`) and medium (`MEDIO`) churn-risk bands of the latest calculation, that is, the risk rows with the largest calculation time, counting only clients whose status is `ATIVO`, the same rule as the churn-risk list. It SHALL carry the time of the latest calculation. While no risk was calculated, the counts SHALL be 0 and the time `null`.

#### Scenario: No risk calculated yet

- **WHEN** no churn risk was calculated
- **THEN** the high and medium counts are 0 and the calculation time is `null`

#### Scenario: Only the latest calculation of each client counts

- **WHEN** a client was high risk on 2026-11-20 and low risk on 2026-11-27, and another client was medium risk on 2026-11-27
- **THEN** the high count is 0, the medium count is 1, and the calculation time is 2026-11-27

#### Scenario: Client missing from the latest calculation

- **WHEN** a client was high risk on 2026-11-20 and has no row in the calculation of 2026-11-27
- **THEN** the client is not counted

#### Scenario: Blocked client is not counted

- **WHEN** a client is high risk in the latest calculation and is blocked in the ERP
- **THEN** the client is not counted

#### Scenario: Same numbers as the list

- **WHEN** the sales manager opens the weekly summary and the churn-risk list without filters
- **THEN** the high and medium counts equal the number of high and medium items of the list
