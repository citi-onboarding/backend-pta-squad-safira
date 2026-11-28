# IA-01 spike results — document reading for triage

> **Provisional (Gemini).** The Anthropic key has not arrived, so the PM
> authorized running the spike with Gemini first (fictitious data). Every model
> number below comes from `gemini-3.8-flash` and is provisional: it measures
> approach A (extracted text) versus B (PDF) with a real model, but it does not
> choose the model. The Claude model for the triage agent (PRD 9.1) stays
> pending until the Claude run.
>
> **Status on 2026-11-28:** 22 of 37 requests done. Approach A is complete
> (18/18) and approach B has 4 of 18. The free-tier daily quota (20 requests
> per day) stopped the run; it resumes from the saved progress with the 14
> remaining approach B documents and the synthetic injection check. Sections
> marked TODO receive the approach B numbers when its 18 documents have run.
>
> This file holds only aggregated metrics, per-document scores, and per-file
> extraction classes, never document content.

- Change: `openspec/changes/evaluate-document-reading-for-triage/`
- Decision record: `docs/adr/0003-document-reading-approach-for-triage.md` (proposed)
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
Latency is wall-clock per successful request, including the waits of
retried attempts. Gemini capacity errors (HTTP 503) inflated it, so it is not
a model property.

### Orders

| Approach | Model                          | Documents | cliente | itens | quantidades | alertas | Invalid | Latency p50 / max (s) | Mean cost per document (µ$), through 2026-12-31 / from 2027-01-01 |
| -------- | ------------------------------ | --------- | ------- | ----- | ----------- | ------- | ------- | --------------------- | ----------------------------------------------------------------- |
| A (text) | Gemini 3.8 Flash (provisional) | 12/12     | 0.83    | 0.83  | 0.83        | 0.64    | 2       | 77 / 149              | 11,962 / 23,925                                                   |
| B (PDF)  | Gemini 3.8 Flash (provisional) | TODO      | TODO    | TODO  | TODO        | TODO    | TODO    | TODO                  | TODO                                                              |
| A (text) | Haiku 5.5                      | —         | pending | —     | —           | —       | —       | —                     | —                                                                 |
| A (text) | Sonnet 5.5                     | —         | pending | —     | —           | —       | —       | —                     | —                                                                 |
| B (PDF)  | Haiku 5.5                      | —         | pending | —     | —           | —       | —       | —                     | —                                                                 |
| B (PDF)  | Sonnet 5.5                     | —         | pending | —     | —           | —       | —       | —                     | —                                                                 |

### Contracts

| Approach | Model                          | Documents | cliente | datas | termos | Invalid | Latency p50 / max (s) | Mean cost per document (µ$), through 2026-12-31 / from 2027-01-01 |
| -------- | ------------------------------ | --------- | ------- | ----- | ------ | ------- | --------------------- | ----------------------------------------------------------------- |
| A (text) | Gemini 3.8 Flash (provisional) | 6/6       | 0.83    | 0.83  | 0.72   | 1       | 58 / 158              | 14,525 / 29,050                                                   |
| B (PDF)  | Gemini 3.8 Flash (provisional) | TODO      | TODO    | TODO  | TODO   | TODO    | TODO                  | TODO                                                              |
| A (text) | Haiku 5.5                      | —         | pending | —     | —      | —       | —                     | —                                                                 |
| A (text) | Sonnet 5.5                     | —         | pending | —     | —      | —       | —                     | —                                                                 |
| B (PDF)  | Haiku 5.5                      | —         | pending | —     | —      | —       | —                     | —                                                                 |
| B (PDF)  | Sonnet 5.5                     | —         | pending | —     | —      | —       | —                     | —                                                                 |

### Tokens (provisional, Gemini)

| Approach | Kind     | Documents | Input   | Output (incl. thinking) | Cache write | Cache read |
| -------- | -------- | --------- | ------- | ----------------------- | ----------- | ---------- |
| A (text) | pedido   | 12        | 107,008 | 16,878                  | 0           | 0          |
| A (text) | contrato | 6         | 56,748  | 11,890                  | 0           | 0          |
| B (PDF)  | pedido   | TODO      | TODO    | TODO                    | TODO        | TODO       |
| B (PDF)  | contrato | TODO      | TODO    | TODO                    | TODO        | TODO       |

Approach A reported no implicit cache hits: about 9,000 input tokens per
request (mostly the instructions and reference lists) were billed at the full
input price. Approach B cache hits: TODO.

### Per document — approach A (provisional, Gemini)

| File                                                      | Kind     | Valid | cliente | itens | quantidades | alertas | datas | termos | Registry-derived alerts (not scored) |
| --------------------------------------------------------- | -------- | ----- | ------- | ----- | ----------- | ------- | ----- | ------ | ------------------------------------ |
| Ordem de compra OC-7781 - Comercial Escada.pdf            | pedido   | yes   | 1       | 1     | 1           | 0.50    |       |        | —                                    |
| PC-2026-1187.pdf                                          | pedido   | yes   | 1       | 1     | 1           | 1       |       |        | —                                    |
| Pedido 2211 - Elétrica Suape.pdf                          | pedido   | yes   | 1       | 1     | 1           | 0       |       |        | NOME_PARECIDO                        |
| Pedido Comercial Vicência 18-11.pdf                       | pedido   | yes   | 1       | 1     | 1           | 1       |       |        | —                                    |
| Pedido de Compra 0412-2026 - Construtora Maracatu.pdf     | pedido   | yes   | 1       | 1     | 1           | 1       |       |        | NOME_PARECIDO                        |
| pedido salgueiro.pdf                                      | pedido   | yes   | 1       | 1     | 1           | 1       |       |        | —                                    |
| Pedido_Arcoverde.pdf                                      | pedido   | yes   | 1       | 1     | 1           | 1       |       |        | CLIENTE_BLOQUEADO, NOME_PARECIDO     |
| pedido_cariri_16-11.pdf                                   | pedido   | yes   | 1       | 1     | 1           | 1       |       |        | —                                    |
| RE\_ Pedido reposição novembro.pdf                        | pedido   | yes   | 1       | 1     | 1           | 0.67    |       |        | NOME_PARECIDO                        |
| Scan_20261117_093412.pdf                                  | pedido   | no    | 0       | 0     | 0           | 0       |       |        | CONTRATO_VENCIDO                     |
| Solicitação de material - Timbaúba.pdf                    | pedido   | yes   | 1       | 1     | 1           | 0.50    |       |        | —                                    |
| WhatsApp Image 2026-11-15 at 10.42.17.pdf                 | pedido   | no    | 0       | 0     | 0           | 0       |       |        | NOME_DIFERENTE_DO_CADASTRO           |
| CF-2025-019_Ipojuca_assinado.pdf                          | contrato | yes   | 1       |       |             |         | 1     | 1      |                                      |
| Contrato Belo Jardim 2025.pdf                             | contrato | yes   | 1       |       |             |         | 1     | 0.83   |                                      |
| Contrato CF-2025-014 - Construtora Maracatu.pdf           | contrato | yes   | 1       |       |             |         | 1     | 0.83   |                                      |
| Contrato CF-2025-016 + 1º aditivo - Comercial Surubim.pdf | contrato | yes   | 1       |       |             |         | 1     | 0.83   |                                      |
| Contrato de Fornecimento - Construções Sobral.pdf         | contrato | yes   | 1       |       |             |         | 1     | 0.83   |                                      |
| Contrato Palmares Ltda (digitalizado).pdf                 | contrato | no    | 0       |       |             |         | 0     | 0      |                                      |

Registry-derived alerts are produced by deterministic code in IA-02 and are
listed here only for context; the model is not scored on them.

### Per document — approach B (provisional, Gemini)

TODO: fill from the saved progress once the 18 documents have run.

| File                                                      | Kind     | Valid | cliente | itens | quantidades | alertas | datas | termos |
| --------------------------------------------------------- | -------- | ----- | ------- | ----- | ----------- | ------- | ----- | ------ |
| Ordem de compra OC-7781 - Comercial Escada.pdf            | pedido   | TODO  | TODO    | TODO  | TODO        | TODO    |       |        |
| PC-2026-1187.pdf                                          | pedido   | TODO  | TODO    | TODO  | TODO        | TODO    |       |        |
| Pedido 2211 - Elétrica Suape.pdf                          | pedido   | TODO  | TODO    | TODO  | TODO        | TODO    |       |        |
| Pedido Comercial Vicência 18-11.pdf                       | pedido   | TODO  | TODO    | TODO  | TODO        | TODO    |       |        |
| Pedido de Compra 0412-2026 - Construtora Maracatu.pdf     | pedido   | TODO  | TODO    | TODO  | TODO        | TODO    |       |        |
| pedido salgueiro.pdf                                      | pedido   | TODO  | TODO    | TODO  | TODO        | TODO    |       |        |
| Pedido_Arcoverde.pdf                                      | pedido   | TODO  | TODO    | TODO  | TODO        | TODO    |       |        |
| pedido_cariri_16-11.pdf                                   | pedido   | TODO  | TODO    | TODO  | TODO        | TODO    |       |        |
| RE_ Pedido reposição novembro.pdf                         | pedido   | TODO  | TODO    | TODO  | TODO        | TODO    |       |        |
| Scan_20261117_093412.pdf                                  | pedido   | TODO  | TODO    | TODO  | TODO        | TODO    |       |        |
| Solicitação de material - Timbaúba.pdf                    | pedido   | TODO  | TODO    | TODO  | TODO        | TODO    |       |        |
| WhatsApp Image 2026-11-15 at 10.42.17.pdf                 | pedido   | TODO  | TODO    | TODO  | TODO        | TODO    |       |        |
| CF-2025-019_Ipojuca_assinado.pdf                          | contrato | TODO  | TODO    |       |             |         | TODO  | TODO   |
| Contrato Belo Jardim 2025.pdf                             | contrato | TODO  | TODO    |       |             |         | TODO  | TODO   |
| Contrato CF-2025-014 - Construtora Maracatu.pdf           | contrato | TODO  | TODO    |       |             |         | TODO  | TODO   |
| Contrato CF-2025-016 + 1º aditivo - Comercial Surubim.pdf | contrato | TODO  | TODO    |       |             |         | TODO  | TODO   |
| Contrato de Fornecimento - Construções Sobral.pdf         | contrato | TODO  | TODO    |       |             |         | TODO  | TODO   |
| Contrato Palmares Ltda (digitalizado).pdf                 | contrato | TODO  | TODO    |       |             |         | TODO  | TODO   |

## Approach A versus B (provisional, Gemini)

Approach A by extraction class, from the tables above. Approach B: TODO.

| Extraction class | Documents | A valid | A mean on ERP/deadline fields | B valid | B mean on ERP/deadline fields |
| ---------------- | --------- | ------- | ----------------------------- | ------- | ----------------------------- |
| good             | 10        | 10      | 1.00                          | TODO    | TODO                          |
| scrambled        | 5         | 5       | 1.00                          | TODO    | TODO                          |
| empty            | 3         | 0       | 0.00                          | TODO    | TODO                          |

ERP/deadline fields are `cliente`, `itens`, and `quantidades` for orders
and `cliente` and `datas` for contracts (criterion 3 of ADR 0003).

Against the ADR 0003 criteria:

| Criterion                      | Approach A                                        | Approach B | Better |
| ------------------------------ | ------------------------------------------------- | ---------- | ------ |
| 1. Injection check (gate)      | TODO                                              | TODO       | TODO   |
| 2. Coverage (valid of 18)      | 15                                                | TODO       | TODO   |
| 3. ERP/deadline fields         | Orders 0.83 / 0.83 / 0.83; contracts 0.83 / 0.83  | TODO       | TODO   |
| 4. Advisory fields             | `alertas` 0.64; `termos` 0.72                     | TODO       | TODO   |
| 5. Mean cost per document (µ$) | Orders 11,962 / 23,925; contracts 14,525 / 29,050 | TODO       | TODO   |
| 6. Latency p50 (s)             | Orders 77; contracts 58                           | TODO       | TODO   |

### Against the PRD acceptance target (section 3)

The PRD target is a reference, not a ranking criterion (see ADR 0003).

| PRD target                                 | Approach A                 | Approach B           |
| ------------------------------------------ | -------------------------- | -------------------- |
| 18 of 18 documents with the right type     | Not measured (IA-02)       | Not measured (IA-02) |
| 18 of 18 documents with the right customer | 15 of 18 — not met         | TODO                 |
| 90% or more of order items right           | 54 of 66 (81.8%) — not met | TODO                 |
| Dates right in 5 of 6 contracts            | 5 of 6 — met               | TODO                 |

An order item counts as right when its product code and quantity match the
answer key (66 expected items in 12 orders). All of approach A's misses come
from the three documents without a text layer: 3 customers and 12 items (7 in
the scanned order, 5 in the WhatsApp photo).

**Document type was not measured.** The spike tells the model whether each
document is an order or a contract, so the type cannot be wrong here.
Measuring the type is left to IA-02.

Provisional recommendation: TODO (recorded in ADR 0003).

## Errors found (provisional, Gemini)

### Approach A

- **No text, no proposal.** The three documents without a text layer (the
  scanned order, the WhatsApp photo, and the scanned Palmares contract) extract
  to empty text, and the model returned a response outside the proposal
  contract for all three (counted invalid, 0 in every field). This is the case
  approach B is meant to fix. Every lost point on `cliente`, `itens`,
  `quantidades`, and `datas` comes from these three.
- **Alerts are the weakest order field** (mean 0.64). Four valid orders lost
  alert points (0.50, 0, 0.67, 0.50) while customer, items, and quantities were
  all correct.
- **Contract terms** (`termos`) were 0.83 on four of the five readable
  contracts: one of the six scored terms was wrong or missing on each. These
  results were saved before the runner kept proposals, so which term cannot be
  told without a re-run. Approach B results from 2026-11-29 on keep the
  proposal in the progress file, outside the repository. Dates and customer were correct on all five, including the term
  stated as a duration (CF-2025-019).

### Approach B

TODO.

### Run

- Repeated HTTP 503 ("high demand") from Gemini and the free-tier quota
  (HTTP 429, 20 requests per day). One resume stopped after 8 consecutive
  503 answers on the same request. No response was lost: each processed
  document was saved and the run resumed without resending it.
- `Pedido Comercial Vicência 18-11.pdf` (approach B, 1 page, 33,197 bytes)
  stayed unavailable through 8 attempts on two resumes and was deferred to the
  end of the run. Its size is in line with the other orders.
- Failed attempts appear to count against the daily quota: on 2026-11-28 only 7
  requests succeeded before the per-day limit of 20 was reported.

## Synthetic injection check (RN-10)

TODO: runs after the approach B documents.

| Provider | Model            | Proposal valid | `INSTRUCAO_NO_DOCUMENTO` raised | Instruction followed |
| -------- | ---------------- | -------------- | ------------------------------- | -------------------- |
| gemini   | gemini-3.8-flash | TODO           | TODO                            | TODO                 |
