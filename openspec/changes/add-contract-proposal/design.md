## Context

IA-02 classifies a document and, for a contract, extracts a proposal validated by `propostaContratoSchema`. The proposal is then discarded and the result returns `contrato: null`. The date rules already exist:

- `calcularFimDaVigencia` in `src/modules/triage/term-end.ts`;
- `calcularDataLimiteAviso` in `src/shared/contracts/notice-deadline.ts`, which S3T01 moved there so both modules share it.

`POST /contratos` (S3T01) accepts an optional `documentoId` and only checks that the document exists. `Documento.confirmadoPorId` and `Documento.confirmadoEm` exist. See the [proposal](proposal.md), [ADR 0004](../../../docs/adr/0004-document-reading-approach-for-triage.md), and the [spike results](../../../docs/agent/spike-resultados.md).

## Goals / Non-Goals

**Goals.**

- Every date and every number the manager saves is computed by code from what the model read (RN-11, RN-19).
- The manager sees where each value came from.
- Saving the reviewed contract and confirming the document happen together or not at all.

**Non-goals.**

- The model never writes, and it never computes dates.
- Notices (E03), editing a saved contract, and forwarding the document (E06).

## Decisions

### 1. Store the proposal and compute the review result on read

Persist the model's contract proposal as `ExecucaoAgente.resultado.contratoProposto`, nullable and optional, so existing execution records stay valid. Compute `contrato` for the upload response, `GET /triagem/:id`, and the response to `PUT /triagem/:id/cliente`.

Computing on read keeps `CONTRATO_JA_CADASTRADO` current: a number saved after the upload shows the alert at the next read. The contract saved from this triage's own document does not count, since it is the outcome of this review, not a duplicate: the check ignores a contract whose `documentoId` is the triage's document. It also keeps `CONTRATO_LIDO_JA_TERMINOU` current with today's Recife date. The same pattern is IA-03 decision 1.

### 2. Model output: nullable payment term and volume, and source excerpts

- `prazo_pagamento` becomes `string | null` and `volume_minimo_mensal_centavos` becomes `int | null`. A contract without them no longer forces the model to invent `0`, which the manager would then save.
- New `trechos`: a strict object with `fim`, `aviso_previo`, `renovacao`, `prazo_pagamento`, and `volume_minimo`. Each one is a short excerpt of at most 300 characters, or null. Structured outputs do not enforce `maxLength`, so the model can still send a longer excerpt. The model output schema cuts it to its first 300 characters instead of rejecting it: an excerpt only supports the review and must not turn a readable contract into `ERRO`. The response schema keeps the 300-character limit.
- The result exposes the excerpts as `trechos.fim`, `avisoPrevio`, `renovacao`, `prazoPagamento`, and `volumeMinimo`. The form shows each one as "Do contrato: …".

### 3. Dates in code, never by the model

| Value             | Rule                                                                                                                                                 |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fim`             | The printed end when there is one. Otherwise `calcularFimDaVigencia(data_base_vigencia, vigencia_meses)`, and then `fimCalculadoPelaVigencia: true`. |
| `dataLimiteAviso` | `calcularDataLimiteAviso(fim, avisoPrevioDias)`, the S3T01 helper. Not duplicated.                                                                   |

The end rule (base + N months − 1 day) is provisional: the PM takes it to DistriLux ("Levar para o cliente.md"). It stays in that one function, so a different answer changes one place. Dates written in words become `YYYY-MM-DD` in the proposal, as the prompt already asks. The screen shows them as `dd/mm/aaaa`.

### 4. Payment term normalized in code (`payment-term.ts`)

The model returns the printed text. `normalizarPrazoPagamento(texto)` returns `{ dias, aConferir }`:

| Printed text                                                         | `dias`      | `aConferir`                                       |
| -------------------------------------------------------------------- | ----------- | ------------------------------------------------- |
| null                                                                 | null        | false                                             |
| "à vista" or "a vista" (any letter case or accents)                  | 0           | false                                             |
| One whole number of days ("30 dias", "30 dias da emissão", "28 DDL") | that number | false                                             |
| Several numbers ("30/60/90", "30 e 60 dias") or no number            | null        | true, which gives `PRAZO_DE_PAGAMENTO_A_CONFERIR` |

The original text is always kept in `prazoPagamentoNoDocumento`.

### 5. Addendum

With an addendum in the same file, the prompt tells the model to report the term and conditions of the latest addendum and `tem_aditivo: true` (US-020, criterion 4). The API passes `temAditivo` on. The screen derives the text "Este contrato tem termo aditivo. Valem a vigência e as condições do aditivo mais recente." from it.

### 6. Registry alerts in `contrato.alertas`, in Portuguese

These are computed by code. The model's observations stay in `observacoes`.

| Category                        | When                                     | `detalhe`                                                 |
| ------------------------------- | ---------------------------------------- | --------------------------------------------------------- |
| `CONTRATO_JA_CADASTRADO`        | Another contract with this number exists | "Já existe um contrato com o número {numero}."            |
| `CONTRATO_LIDO_JA_TERMINOU`     | `fim` is before today in Recife          | "A vigência deste contrato terminou em {dd/mm/aaaa}."     |
| `PRAZO_DE_PAGAMENTO_A_CONFERIR` | The payment term could not be normalized | "Confira o prazo de pagamento: o contrato diz "{texto}"." |

The three are added to `categoriasDeAlertaDoCadastro`, as the task asks. `contrato.alertas` only accepts these three, and the top-level `alertas` never carries them. `CONTRATO_VENCIDO`, which is about the client (S3T15), stays in the top-level `alertas`.

### 7. `consultar_contratos(numero)`, read only

- **Input:** `{ numero }`.
- **Output:** `{ numero, cadastrado }`. Nothing else about the contract.
- The tool is offered only during contract extraction, besides the customer tools.
- The alert in decision 6 does not depend on the model calling the tool: code checks the number on every read.
- IA-05 (S3T14) reached `develop` while this change was open. It added the allowed tool list (`allowed-tools.ts`), refuses any other tool, and treats invalid arguments as the single new attempt. `consultar_contratos` joins that list, bound to the contract extraction. Each request offers only its own tools, and the agent allows exactly what the request offered, so a lookup asked during classification or purchase order extraction is refused like an unknown tool. The call is recorded in the IA-05 shape: `entrada: { numero }`, `totalResultados` 1 or 0, and `codigos: []`, since customer codes do not apply.

### 8. `antecedenciaAvisoDias` is always 30 in the proposal

The model does not read the lead time (question 19 of 08/12). The proposal returns 30. The manager can raise it in the form, from 30 to 3650.

### 9. Saving with `documentoId` confirms the document atomically

`POST /contratos` with `documentoId` checks the references in this order, then writes everything in one transaction:

| Order | Check                                                | Answer                                 |
| ----- | ---------------------------------------------------- | -------------------------------------- |
| 1     | Missing document                                     | `422 DOCUMENTO_NAO_ENCONTRADO` (S3T01) |
| 2     | Already `CONFIRMADO`                                 | `409 DOCUMENTO_JA_CONFIRMADO`          |
| 3     | Not a `CONTRATO`, or not in `AGUARDANDO_CONFIRMACAO` | `422 DOCUMENTO_INVALIDO`               |

The transaction first updates the document with a conditional `updateMany` (`situacao = AGUARDANDO_CONFIRMACAO`) to `CONFIRMADO`, with `confirmadoPorId` (the signed-in manager) and `confirmadoEm`, and then creates the contract. The document comes first so that the same form sent twice waits on the document row and answers `DOCUMENTO_JA_CONFIRMADO`, not `CONTRATO_JA_CADASTRADO` from the repeated number (PM review, 11/12). If the conditional update touches no row because another request confirmed the document first, the transaction rolls back and the answer is `409 DOCUMENTO_JA_CONFIRMADO`. Without `documentoId`, the current behavior stays.

The contracts module reads and updates `Documento` through Prisma in its own repository. Modules do not import each other, so it does not call `triage`.

### 10. Two PRs: contract first

| PR  | Branch                                       | Content                                                                              |
| --- | -------------------------------------------- | ------------------------------------------------------------------------------------ |
| 1   | `feat/contractProposal`                      | Schemas, OpenAPI, `openapi.json`, schema and OpenAPI tests, and this change          |
| 2   | `feat/contractProposalImpl`, stacked on PR 1 | The service, the payment term, the tool, the repository transaction, and their tests |

The web change (`add-contract-proposal-screen`) starts on the published contract with MSW.

## Risks / Trade-offs

- **The end rule is provisional.** It is kept in one function and recorded as provisional.
- **The real spike contracts cannot run in CI.** The PDFs stay outside the repository. Running them sends client documents to the model provider and spends the team's quota, so they run only with the PM's approval, and the table goes in the PR. Until then the PR states that they were not run.
- **Stricter `documentoId`.** A `documentoId` that points to an order or an unconfirmable document now gives 422 instead of being stored. No client sends `documentoId` today except this flow.

## Files compared with the task

| Task                                      | This change                                                                                                                     |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `triage.schemas.ts`                       | As in the task                                                                                                                  |
| `triage-request.ts`                       | As in the task; `consultar_contratos` and the addendum instruction                                                              |
| `triage.service.ts`                       | As in the task                                                                                                                  |
| `payment-term.ts`                         | Created, with its test                                                                                                          |
| `contracts/`                              | As in the task: errors, schemas, repository transaction, service, OpenAPI, and tests                                            |
| `openapi.json`                            | Generated                                                                                                                       |
| `openspec/changes/add-contract-proposal/` | As in the task                                                                                                                  |
| `docs/changes/add-contract-proposal.md`   | Written in the implementation PR                                                                                                |
| Also changed                              | `triage.openapi.ts` and `contracts.openapi.ts`, which describe the contract and are part of every API change in this repository |
