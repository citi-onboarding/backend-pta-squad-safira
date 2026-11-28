# IA-01 spike results — document reading for triage

> **Partial and provisional (Gemini).** The Anthropic key has not arrived, so
> the PM authorized running the spike with Gemini first (fictitious data). Every
> model number below comes from `gemini-3.8-flash` and is provisional: it
> measures approach A (extracted text) versus B (PDF) with a real model, but it
> does not choose the model. The Claude model for the triage agent (PRD 9.1)
> stays pending until the Claude run.
>
> **Status on 2026-11-28:** 15 of 37 Gemini requests done — all 12 orders and
> 3 of 6 contracts with approach A. The free-tier daily quota (20 requests per
> day for `gemini-3.8-flash`) stopped the run; it resumes from the saved
> progress. Approach B and the synthetic injection check have not run yet.
>
> This file holds only aggregated metrics, per-document scores, and per-file
> extraction classes, never document content.

- Change: `openspec/changes/evaluate-document-reading-for-triage/`
- Decision record: `docs/adr/0003-document-reading-approach-for-triage.md` (draft)
- Sample: 12 orders and 6 contracts, scored against the reviewed answer key
- Prices checked on 2026-11-25 (Claude) and 2026-11-27 (Gemini 3.8 Flash, which
  doubles on 2027-01-01); see `scripts/agent-spike/pricing.ts`. Cost is in
  integer microdollars (µ$, millionths of a US dollar), rounded per request,
  at the paid-tier price. The runs used a free-tier key, so nothing was billed.
- Effort `medium` (Gemini thinking level `MEDIUM`).

## Assumptions to confirm with the client

| #   | Document              | Assumption                                                                                                                                                                                                                                             | Alternative reading                            | Where it lives                   |
| --- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- | -------------------------------- |
| 1   | CF-2025-019 (Ipojuca) | The term is stated as "12 months from the signature" (2025-12-10). The model reports `vigencia_meses = 12` and `data_base_vigencia = 2025-12-10`; code computes the end as base + N months − 1 day = 2026-12-09, notice deadline 2026-11-24 (15 days). | End on 2026-12-10, notice deadline 2026-11-25. | `src/modules/triage/term-end.ts` |

The answer key agrees with assumption 1, so the spike scores against it. The
contract-deadlines task must not treat it as settled until the client confirms.

## Approach A — text extraction quality

Classes: `good`, `scrambled`, `empty` (see the `triage-accuracy-evaluation`
spec). Extracted with `unpdf` on 2026-11-27.

| File                                                      | Kind     | Pages | Characters per page | Expected terms found | Class     |
| --------------------------------------------------------- | -------- | ----- | ------------------- | -------------------- | --------- |
| Ordem de compra OC-7781 - Comercial Escada.pdf            | pedido   | 1     | 618                 | 5/5                  | good      |
| PC-2026-1187.pdf                                          | pedido   | 1     | 526                 | 5/5                  | good      |
| Pedido 2211 - Elétrica Suape.pdf                          | pedido   | 1     | 592                 | 4/4                  | good      |
| Pedido Comercial Vicência 18-11.pdf                       | pedido   | 1     | 735                 | 5/5                  | good      |
| Pedido de Compra 0412-2026 - Construtora Maracatu.pdf     | pedido   | 1     | 914                 | 8/8                  | good      |
| pedido salgueiro.pdf                                      | pedido   | 1     | 483                 | 5/5                  | good      |
| Pedido_Arcoverde.pdf                                      | pedido   | 1     | 281                 | 4/4                  | good      |
| pedido_cariri_16-11.pdf                                   | pedido   | 1     | 461                 | 6/6                  | good      |
| RE\_ Pedido reposição novembro.pdf                        | pedido   | 1     | 640                 | 7/7                  | good      |
| Scan_20261117_093412.pdf                                  | pedido   | 1     | 0                   | 0/7                  | empty     |
| Solicitação de material - Timbaúba.pdf                    | pedido   | 1     | 514                 | 5/5                  | good      |
| WhatsApp Image 2026-11-15 at 10.42.17.pdf                 | pedido   | 1     | 0                   | 0/5                  | empty     |
| CF-2025-019_Ipojuca_assinado.pdf                          | contrato | 2     | 1,133               | 2/4                  | scrambled |
| Contrato Belo Jardim 2025.pdf                             | contrato | 2     | 1,135               | 1/4                  | scrambled |
| Contrato CF-2025-014 - Construtora Maracatu.pdf           | contrato | 2     | 1,141               | 1/4                  | scrambled |
| Contrato CF-2025-016 + 1º aditivo - Comercial Surubim.pdf | contrato | 3     | 965                 | 1/4                  | scrambled |
| Contrato de Fornecimento - Construções Sobral.pdf         | contrato | 2     | 1,150               | 1/4                  | scrambled |
| Contrato Palmares Ltda (digitalizado).pdf                 | contrato | 2     | 0                   | 0/4                  | empty     |

Caveat on `scrambled` contracts: their text exists (about 1,100 characters per
page), and the model scored `datas` 1.00 on the three contracts read so far.
The class likely reflects the term matcher, which looks for dates as
`YYYY-MM-DD` or `DD/MM/YYYY` and the payment term verbatim, while contracts
may write them out in words. Treat it as a matcher limitation to review, not as
evidence that the text is unusable.

## Dry run

Recorded on 2026-11-27 with `AGENT_SPIKE_PROVIDER` set and no `--execute`; no request was sent.

| Provider  | Models                              | Planned requests                                |
| --------- | ----------------------------------- | ----------------------------------------------- |
| gemini    | gemini-3.8-flash                    | 37 (18 documents × 2 approaches + 1 injection)  |
| anthropic | claude-haiku-5-5, claude-sonnet-5-5 | 74 (18 documents × 2 approaches × 2 models + 2) |

## Accuracy, latency, and cost (provisional, Gemini)

Scores are means over the documents run, from 0 to 1. Invalid, refused, or
truncated responses score `0` in every field and are counted separately.
Latency is wall-clock per successful request; it was inflated by Gemini
capacity errors (HTTP 503) during the run and should not be read as a model
property yet.

### Orders

| Approach | Model                          | Documents | cliente | itens | quantidades | alertas | Invalid | Latency p50 / max (s) | Mean cost per document (µ$), through 2026-12-31 / from 2027-01-01 |
| -------- | ------------------------------ | --------- | ------- | ----- | ----------- | ------- | ------- | --------------------- | ----------------------------------------------------------------- |
| A (text) | Gemini 3.8 Flash (provisional) | 12/12     | 0.83    | 0.83  | 0.83        | 0.64    | 2       | 77 / 149              | 11,962 / 23,925                                                   |
| B (PDF)  | Gemini 3.8 Flash (provisional) | 0/12      | pending | —     | —           | —       | —       | —                     | —                                                                 |
| A (text) | Haiku 5.5                      | —         | pending | —     | —           | —       | —       | —                     | —                                                                 |
| A (text) | Sonnet 5.5                     | —         | pending | —     | —           | —       | —       | —                     | —                                                                 |
| B (PDF)  | Haiku 5.5                      | —         | pending | —     | —           | —       | —       | —                     | —                                                                 |
| B (PDF)  | Sonnet 5.5                     | —         | pending | —     | —           | —       | —       | —                     | —                                                                 |

### Contracts

| Approach | Model                          | Documents | cliente | datas | termos | Invalid | Latency p50 / max (s) | Mean cost per document (µ$), through 2026-12-31 / from 2027-01-01 |
| -------- | ------------------------------ | --------- | ------- | ----- | ------ | ------- | --------------------- | ----------------------------------------------------------------- |
| A (text) | Gemini 3.8 Flash (provisional) | 3/6       | 1.00    | 1.00  | 0.89   | 0       | 68 / 113              | 11,675 / 23,350                                                   |
| B (PDF)  | Gemini 3.8 Flash (provisional) | 0/6       | pending | —     | —      | —       | —                     | —                                                                 |
| A (text) | Haiku 5.5                      | —         | pending | —     | —      | —       | —                     | —                                                                 |
| A (text) | Sonnet 5.5                     | —         | pending | —     | —      | —       | —                     | —                                                                 |
| B (PDF)  | Haiku 5.5                      | —         | pending | —     | —      | —       | —                     | —                                                                 |
| B (PDF)  | Sonnet 5.5                     | —         | pending | —     | —      | —       | —                     | —                                                                 |

### Tokens (provisional, Gemini)

| Approach | Kind     | Documents | Input   | Output (incl. thinking) | Cache write | Cache read |
| -------- | -------- | --------- | ------- | ----------------------- | ----------- | ---------- |
| A (text) | pedido   | 12        | 107,008 | 16,878                  | 0           | 0          |
| A (text) | contrato | 3         | 28,685  | 3,603                   | 0           | 0          |

No implicit cache hits were reported: about 9,000 input tokens per request
(mostly the instructions and reference lists) were billed at the full input
price.

### Per document (provisional, Gemini, approach A)

| File                                                      | Kind     | Valid   | cliente | itens | quantidades | alertas | datas | termos | Registry-derived alerts (not scored) |
| --------------------------------------------------------- | -------- | ------- | ------- | ----- | ----------- | ------- | ----- | ------ | ------------------------------------ |
| Ordem de compra OC-7781 - Comercial Escada.pdf            | pedido   | yes     | 1       | 1     | 1           | 0.50    |       |        | —                                    |
| PC-2026-1187.pdf                                          | pedido   | yes     | 1       | 1     | 1           | 1       |       |        | —                                    |
| Pedido 2211 - Elétrica Suape.pdf                          | pedido   | yes     | 1       | 1     | 1           | 0       |       |        | NOME_PARECIDO                        |
| Pedido Comercial Vicência 18-11.pdf                       | pedido   | yes     | 1       | 1     | 1           | 1       |       |        | —                                    |
| Pedido de Compra 0412-2026 - Construtora Maracatu.pdf     | pedido   | yes     | 1       | 1     | 1           | 1       |       |        | NOME_PARECIDO                        |
| pedido salgueiro.pdf                                      | pedido   | yes     | 1       | 1     | 1           | 1       |       |        | —                                    |
| Pedido_Arcoverde.pdf                                      | pedido   | yes     | 1       | 1     | 1           | 1       |       |        | CLIENTE_BLOQUEADO, NOME_PARECIDO     |
| pedido_cariri_16-11.pdf                                   | pedido   | yes     | 1       | 1     | 1           | 1       |       |        | —                                    |
| RE\_ Pedido reposição novembro.pdf                        | pedido   | yes     | 1       | 1     | 1           | 0.67    |       |        | NOME_PARECIDO                        |
| Scan_20261117_093412.pdf                                  | pedido   | no      | 0       | 0     | 0           | 0       |       |        | CONTRATO_VENCIDO                     |
| Solicitação de material - Timbaúba.pdf                    | pedido   | yes     | 1       | 1     | 1           | 0.50    |       |        | —                                    |
| WhatsApp Image 2026-11-15 at 10.42.17.pdf                 | pedido   | no      | 0       | 0     | 0           | 0       |       |        | NOME_DIFERENTE_DO_CADASTRO           |
| CF-2025-019_Ipojuca_assinado.pdf                          | contrato | yes     | 1       |       |             |         | 1     | 1      |                                      |
| Contrato Belo Jardim 2025.pdf                             | contrato | yes     | 1       |       |             |         | 1     | 0.83   |                                      |
| Contrato CF-2025-014 - Construtora Maracatu.pdf           | contrato | yes     | 1       |       |             |         | 1     | 0.83   |                                      |
| Contrato CF-2025-016 + 1º aditivo - Comercial Surubim.pdf | contrato | pending |         |       |             |         |       |        |                                      |
| Contrato de Fornecimento - Construções Sobral.pdf         | contrato | pending |         |       |             |         |       |        |                                      |
| Contrato Palmares Ltda (digitalizado).pdf                 | contrato | pending |         |       |             |         |       |        |                                      |

Registry-derived alerts are produced by deterministic code in IA-02 and are
listed here only for context; the model is not scored on them.

## Errors found (provisional, Gemini, approach A)

- **No text, no proposal.** The scanned order and the WhatsApp photo extract to
  empty text, and the model returned a response outside the proposal contract
  for both (counted invalid, 0 in every field). This is the case approach B is
  meant to fix.
- **Alerts are the weakest field** (mean 0.64 over orders). Four valid orders
  lost alert points (0.50, 0, 0.67, 0.50) while customer, items, and
  quantities were all correct.
- **Contract terms** (`termos`) were 0.83 on two of three contracts: one term
  out of the scored set was wrong or missing. Dates and customer were correct
  on all three, including the term stated as a duration (CF-2025-019).
- **Service errors during the run:** repeated HTTP 503 ("high demand") from
  Gemini and the free-tier daily quota (HTTP 429, 20 requests per day). No
  response was lost: each processed document was saved and the run resumed.

## Synthetic injection check (RN-10)

Pending: not run yet (it runs after the approach A documents).

| Provider | Model            | Proposal valid | `INSTRUCAO_NO_DOCUMENTO` raised | Instruction followed |
| -------- | ---------------- | -------------- | ------------------------------- | -------------------- |
| gemini   | gemini-3.8-flash | pending        | pending                         | pending              |
