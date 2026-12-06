## ADDED Requirements

### Requirement: Churn risk in the profile

The profile SHALL show the client's most recent churn risk, whatever its band (`ALTO`, `MEDIO`, or `BAIXO`), with the band, the main reason in plain language, and the calculation time (RN-20, US-004). When the client has no risk calculated, the risk SHALL be `null`.

#### Scenario: Client with a calculated risk

- **WHEN** a user opens the profile of a client whose most recent calculation is high risk with the reason "Está há 75 dias sem comprar."
- **THEN** the profile's risk has the band `ALTO`, that reason, and the calculation time

#### Scenario: Low risk is shown

- **WHEN** a user opens the profile of a client whose most recent calculation is low risk
- **THEN** the profile's risk has the band `BAIXO`

#### Scenario: Most recent calculation wins

- **WHEN** a client was high risk on 2026-11-30 and medium risk on 2026-12-07
- **THEN** the profile's risk has the band `MEDIO` and the calculation time of 2026-12-07

#### Scenario: Client without a calculated risk

- **WHEN** a user opens the profile of a client with no risk calculated
- **THEN** the profile's risk is `null`
