## Purpose

Defines how submitting a portal order to the ERP behaves when the ERP does not answer and when requests compete for the same order.

## ADDED Requirements

### Requirement: Growing wait between ERP create attempts

When an ERP create attempt gets no answer, finds the ERP unavailable or hits the ERP usage limit (429), and another attempt is allowed, the system SHALL wait before it. Without a `Retry-After`, the wait MUST be 500 ms before the second attempt and 1000 ms before the third. A `Retry-After` from the ERP MUST take precedence over these values. A wait that would reach the two-minute submission deadline MUST end the submission without waiting, and the history MUST count only the attempts made.

#### Scenario: Unavailable ERP without Retry-After

- **WHEN** the first two create attempts answer 503 without `Retry-After` and the third succeeds
- **THEN** the system waits 500 ms before the second attempt and 1000 ms before the third
- **AND** the three attempts use the same submission key and the API responds 200

#### Scenario: Usage limit without Retry-After

- **WHEN** the first two create attempts answer 429 without `Retry-After` and the third succeeds
- **THEN** the system waits 500 ms before the second attempt and 1000 ms before the third
- **AND** the API responds 200

#### Scenario: No wait after the last attempt

- **WHEN** the three create attempts get no answer
- **THEN** the system waits only before the second and the third attempt
- **AND** the API responds 502 ERRO_DE_ENVIO with the history reason "O ERP não confirmou o pedido após 3 tentativas."

#### Scenario: Retry-After takes precedence

- **WHEN** a create attempt answers 503 with a `Retry-After` of 5 seconds
- **THEN** the system waits 5 seconds before the next attempt

#### Scenario: Wait would pass the deadline

- **WHEN** a create attempt fails without `Retry-After` and the wait before the next one would reach the submission deadline
- **THEN** the system neither waits nor tries again
- **AND** the API responds 502 ERRO_DE_ENVIO and the history reason states the number of attempts actually made

### Requirement: Contended submission answers by the saved status

When a submission cannot take the lock after its second try, or finds right after taking it that the order is no longer held by this request, the API SHALL answer according to the status saved at that moment. It MUST NOT report a `statusPedido` different from that status, MUST NOT try the lock again and MUST NOT call the ERP create.

#### Scenario: Order already sent

- **WHEN** the saved status is ENVIADO_AO_ERP
- **THEN** the API responds 200 with the order and its numeroErp

#### Scenario: Another submission finished between the lock and its confirmation

- **WHEN** the request takes the lock and the order is saved as ENVIADO_AO_ERP before the request reads it again
- **THEN** the API responds 200 with the order and its numeroErp

#### Scenario: Order with finance

- **WHEN** the saved status is AGUARDANDO_FINANCEIRO, APROVADO, or RECUSADO
- **THEN** the API responds 409 ENVIO_NAO_PERMITIDO with statusPedido set to that status

#### Scenario: Send in progress

- **WHEN** the saved status is ENVIANDO under another request
- **THEN** the API responds 409 JA_EM_ENVIO with statusPedido ENVIANDO

#### Scenario: Order still in a status that starts a submission

- **WHEN** the saved status is RASCUNHO, BLOQUEADO_POR_CREDITO, or ERRO_DE_ENVIO
- **THEN** the API responds 500 without internal details, and the cause is logged
- **AND** the order is not changed by this answer
