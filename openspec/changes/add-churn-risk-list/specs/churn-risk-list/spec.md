## ADDED Requirements

### Requirement: Access to the churn-risk list

Reading the churn-risk list and recording a contact SHALL require a session; a request without one MUST receive 401. The sales manager, the finance role, and salespeople with a salesperson code SHALL read the list. The administrator and a salesperson without a salesperson code MUST receive 403. Every 400, 401, 403, 404, and 409 answer SHALL be an RFC 9457 Problem Details body.

#### Scenario: Request without a session

- **WHEN** a request without a session reads the churn-risk list
- **THEN** the system responds 401 with a Problem Details body

#### Scenario: Request without a session records a contact

- **WHEN** a request without a session records a contact
- **THEN** the system responds 401 with a Problem Details body and nothing is recorded

#### Scenario: Administrator reads the list

- **WHEN** an administrator reads the churn-risk list
- **THEN** the system responds 403 with a Problem Details body

#### Scenario: Salesperson without a salesperson code

- **WHEN** a salesperson without a salesperson code reads the churn-risk list
- **THEN** the system responds 403

### Requirement: Latest calculation only

The list SHALL contain only the risks of the latest calculation, that is, the risk rows with the largest calculation time, and only those in the high (`ALTO`) and medium (`MEDIO`) bands. A client SHALL appear only while its status is `ATIVO`. A client that is missing from the latest calculation, or that is blocked or inactive, MUST NOT appear through an older risk row. The list SHALL carry the time of the latest calculation, or `null` when no risk was ever calculated.

#### Scenario: No risk calculated yet

- **WHEN** no churn risk was ever calculated
- **THEN** the system responds 200 with `calculadoEm` null and an empty list

#### Scenario: Only the latest calculation counts

- **WHEN** a client was high risk in the calculation of 2026-11-30 and low risk in the calculation of 2026-12-07
- **THEN** the list of 2026-12-07 does not contain that client

#### Scenario: Blocked client with an older high risk

- **WHEN** a client was high risk in the latest calculation and is now blocked in the ERP
- **THEN** the list does not contain that client

#### Scenario: Client missing from the latest calculation

- **WHEN** a client was high risk on 2026-11-30 and has no row in the calculation of 2026-12-07
- **THEN** the list of 2026-12-07 does not contain that client

#### Scenario: Low risk is not listed

- **WHEN** a client is low risk (`BAIXO`) in the latest calculation
- **THEN** the list does not contain that client

### Requirement: Order of the list

The list SHALL be ordered from the highest risk to the lowest: high band before medium band, then the larger probability first, then the company name, then the client id.

#### Scenario: High before medium

- **WHEN** C9001 is high risk and C9005 is medium risk in the latest calculation
- **THEN** C9001 comes before C9005

#### Scenario: Same band, larger probability first

- **WHEN** two clients are high risk with probabilities 0.91 and 0.78
- **THEN** the client with 0.91 comes first

### Requirement: Portfolio and filters

A salesperson SHALL see only the clients of their own portfolio (RN-08) and MUST receive 403 when sending a non-empty `vendedor` filter. The sales manager and the finance role SHALL see every portfolio and MAY filter by `vendedor`, the salesperson's name in the ERP (`codigoVendedor`). Every role MAY filter by `segmento`, the client's segment, matched exactly. An empty filter SHALL be the same as omitting it. The list SHALL also carry, for the filter choices, the distinct segments and the distinct salespeople (`codigoVendedor` with the portal name or `null`) of the listed clients before the `vendedor` and `segmento` filters, within the user's portfolio, each ordered by its value.

#### Scenario: Finance sees every portfolio

- **WHEN** a finance user reads the list without filters
- **THEN** the clients of every portfolio in the latest calculation are listed, the same as for the sales manager

#### Scenario: Empty filter

- **WHEN** the sales manager sends `vendedor` and `segmento` empty
- **THEN** the list is the same as without the filters

#### Scenario: Sales manager filters by segment

- **WHEN** the sales manager filters by the segment Construtora
- **THEN** only clients of the segment Construtora are listed, and `segmentos` still contains every segment of the unfiltered list

#### Scenario: Sales manager filters by salesperson

- **WHEN** the sales manager filters by the salesperson "Patrícia Lins"
- **THEN** only clients whose salesperson in the ERP is "Patrícia Lins" are listed

#### Scenario: Salesperson sees only their portfolio

- **WHEN** the salesperson whose ERP name is Patrícia Lins reads the list
- **THEN** only clients of Patrícia Lins are listed, and `vendedores` contains only Patrícia Lins

#### Scenario: Salesperson sends the salesperson filter

- **WHEN** a salesperson sends a non-empty `vendedor`
- **THEN** the system responds 403

#### Scenario: Unknown query parameter

- **WHEN** a request sends a query parameter other than `vendedor` and `segmento`
- **THEN** the system responds 400

### Requirement: Revenue and last purchase from receivables

Each item SHALL carry the client's revenue of the last 12 months, the sum of the amounts of the client's receivables issued from 365 days before today up to today (America/Recife), from both origins, ERP and spreadsheet (RN-17), whatever their payment status. Each item SHALL carry the date of the last purchase, the latest issue date of the client's receivables from either origin, or `null` when the client has none; the same rule as the profile's last order. Neither value SHALL use the orders placed shown as sales in the dashboard.

#### Scenario: Receivable on the 365-day edge

- **WHEN** today is 2026-12-07 and a receivable was issued on 2025-12-07
- **THEN** its amount counts in the revenue of the last 12 months

#### Scenario: Receivable older than 365 days

- **WHEN** today is 2026-12-07 and a receivable was issued on 2025-12-06
- **THEN** its amount does not count in the revenue of the last 12 months

#### Scenario: Client without receivables

- **WHEN** a listed client has no receivable
- **THEN** its revenue is 0 and its last purchase is `null`

#### Scenario: Portal order without receivable

- **WHEN** a client has an order sent to the ERP and no receivable for it yet
- **THEN** the order changes neither the revenue nor the last purchase

### Requirement: Contact record

Each item SHALL carry the client's most recent recorded contact, from any calculation, with its time, the name of the user who recorded it, its outcome, and its next action, or `null` when none was recorded; a contact recorded before question 20 was answered SHALL have a `null` outcome and next action. The salesperson SHALL record the contact attempt for a client of their own portfolio, and the sales manager for any client, on the client's current risk (question 20, answered by DistriLux on 2026-12-08); the answer SHALL be the updated item. The request MUST carry `resultado`, one of `VAI_VOLTAR_A_COMPRAR`, `SEM_INTERESSE`, `PROBLEMA_COM_A_DISTRILUX`, `SEM_RESPOSTA`, or `CLIENTE_PERDIDO`, and `proximaAcao`, 1 to 500 characters after trimming; otherwise it MUST answer 400 and record nothing. `CLIENTE_PERDIDO` SHALL be how the salesperson marks the client as lost after checking the situation (question 18). A salesperson MUST get 404 for a risk of a client of another portfolio (RN-08). A risk that already has a contact MUST answer 409 with `codigo` `CONTATO_JA_REGISTRADO`. A risk that is not an item of the current list MUST answer 409 with `codigo` `RISCO_DESATUALIZADO`: a risk that is not the client's most recent calculation, a risk outside the latest calculation, a low-risk (`BAIXO`) risk, or a risk of a client that is no longer `ATIVO`. A risk that does not exist MUST answer 404. A malformed risk id MUST answer 400. The contact SHALL be recorded only while the risk is still an item of the current list and has no contact, checked in the same statement that writes it, so a recalculation or a status change at the same moment never records a contact on a risk that is no longer listed.

#### Scenario: Sales manager records a contact

- **WHEN** the sales manager Fernanda records the contact of the current risk of C9001 with the outcome `SEM_INTERESSE` and the next action "Visitar a obra nova em janeiro."
- **THEN** the system responds 200 with the item, whose `contato` has the current time, "Fernanda Cavalcanti", that outcome, and that next action

#### Scenario: Salesperson records the contact of their own client

- **WHEN** the salesperson Patrícia records the contact of the current risk of a client of her portfolio
- **THEN** the system responds 200 and the contact is recorded with her name

#### Scenario: Salesperson and a client of another portfolio

- **WHEN** the salesperson Patrícia records the contact of the current risk of a client of another salesperson
- **THEN** the system responds 404 and nothing is recorded

#### Scenario: Contact without outcome or next action

- **WHEN** a user records a contact without `resultado`, with an unknown `resultado`, or with a blank or longer than 500 characters `proximaAcao`
- **THEN** the system responds 400 and nothing is recorded

#### Scenario: Contact recorded before the outcome existed

- **WHEN** a contact was recorded before question 20 was answered
- **THEN** its `resultado` and `proximaAcao` are `null`

#### Scenario: Contact from an earlier calculation

- **WHEN** a contact was recorded on the calculation of 2026-11-30 and the client is still listed on 2026-12-07
- **THEN** the item of 2026-12-07 shows that contact

#### Scenario: Contact already recorded

- **WHEN** the sales manager records the contact of a risk that already has one
- **THEN** the system responds 409 with `codigo` `CONTATO_JA_REGISTRADO` and the first contact is kept

#### Scenario: Outdated risk

- **WHEN** the sales manager records the contact of a risk that is not the client's most recent calculation
- **THEN** the system responds 409 with `codigo` `RISCO_DESATUALIZADO` and nothing is recorded

#### Scenario: Risk that is no longer listed

- **WHEN** the sales manager records the contact of a client's most recent risk, and that risk is low risk, or the client is now blocked, or the risk is older than the latest calculation
- **THEN** the system responds 409 with `codigo` `RISCO_DESATUALIZADO` and nothing is recorded

#### Scenario: Client blocked at the moment of the contact

- **WHEN** the ERP sync blocks the client after the risk was read and before the contact is written
- **THEN** the system responds 409 with `codigo` `RISCO_DESATUALIZADO` and nothing is recorded

#### Scenario: Risk that does not exist

- **WHEN** the sales manager records the contact of a risk id that does not exist
- **THEN** the system responds 404

#### Scenario: Malformed risk id

- **WHEN** the sales manager records the contact of a risk id that is not a UUID
- **THEN** the system responds 400 with a Problem Details body

#### Scenario: Other roles record a contact

- **WHEN** a finance user, an administrator, or a salesperson without a salesperson code records a contact
- **THEN** the system responds 403 and nothing is recorded

### Requirement: Contact deadline for high risk

A high-risk item SHALL carry a contact deadline: 2 business days (Monday to Friday; holidays do not count, provisional until DistriLux answers about holidays) after the calculation date (America/Recife) of the first calculation of the client's current run in the high band, the consecutive calculations, up to the latest, in which that client was high risk. A calculation in which the client has no risk, or a risk in another band, SHALL end the run. While a real calculation exists, the calculations of the development seed (`versaoModelo` `seed`) SHALL not count, neither in the run nor as a gap. The item SHALL be marked as late contact when today (America/Recife) is after the deadline and no contact was recorded on or after the start of that run. A medium-risk item SHALL have no deadline and SHALL never be late. (Question 20, answered by DistriLux on 2026-12-08: try the contact within two business days of the alert.)

#### Scenario: Deadline across a weekend

- **WHEN** a client became high risk in a calculation on Thursday 2026-12-03
- **THEN** its deadline is Monday 2026-12-07

#### Scenario: Three weeks in a row do not restart the deadline

- **WHEN** a client was high risk in the calculations of 2026-11-23, 2026-11-30, and 2026-12-07
- **THEN** its deadline is 2026-11-25, counted from 2026-11-23

#### Scenario: Week left out of the calculation restarts the run

- **WHEN** a client was high risk on 2026-11-09, had no risk in the calculation of 2026-11-16, and was high risk on 2026-11-23 and 2026-11-30
- **THEN** its run starts on 2026-11-23 and its deadline is 2026-11-25

#### Scenario: Seed calculation before the real ones

- **WHEN** the seed calculation of 2026-11-02 put a client in high risk and the real calculations of 2026-11-09 to 2026-11-30 kept it high risk
- **THEN** its run starts on 2026-11-09 and its deadline is 2026-11-11

#### Scenario: Last day of the deadline

- **WHEN** a client became high risk on Monday 2026-12-07, has no contact, and today is Wednesday 2026-12-09
- **THEN** the item is not late

#### Scenario: Third business day without contact

- **WHEN** a client became high risk on Monday 2026-12-07, has no contact, and today is Thursday 2026-12-10
- **THEN** the item is late

#### Scenario: Contact within the run

- **WHEN** a client became high risk on 2026-12-07, a contact was recorded on 2026-12-09, and today is 2026-12-21
- **THEN** the item is not late

#### Scenario: Contact before the run

- **WHEN** a contact was recorded on 2026-11-02, the client became high risk again on 2026-12-07 after a medium-risk calculation, and today is 2026-12-15
- **THEN** the item shows the contact of 2026-11-02 and is late

#### Scenario: Medium risk has no deadline

- **WHEN** a client is medium risk
- **THEN** its deadline is `null` and it is not late
