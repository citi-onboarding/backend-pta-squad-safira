---
title: ADR-0004
status: accepted
date: 2026-11-28
owners: [Gabriel Freitas de Albuquerque]
tags: [triage, ai-agent, documents]
supersedes: null
superseded_by: null
---

# 0004: Document reading approach for the triage agent

> **Accepted by the PM on 2026-12-03, after the Claude run (2026-12-01).** The A × B
> comparison first ran on `gemini-3.5-flash-lite` (2026-11-28, free tier),
> while the Anthropic key was pending. With the key, the PM approved running
> the spike on Claude Haiku 5.5 and Sonnet 5.5 (74 requests each, effort
> `medium`, fictitious data). Haiku 5.5 with approach B met the switch
> criterion (see "Model"), so the decision keeps **approach B** and **Claude
> Haiku 5.5**, with Sonnet 5.5 as the fallback.

## Context

The triage agent (PRD 9.1, task IA-02) reads customer purchase orders and supply
contracts sent as PDFs and proposes structured data for a person to confirm.
The documents vary: text PDFs, printed spreadsheets, printed e-mails, scans,
and a photo of a handwritten order. A person confirms every proposal, but a
wrong customer, item, or quantity that slips through reaches the ERP order,
and a wrong contract date moves a notice deadline (RN-11).

How the document reaches the model is cross-cutting and hard to reverse once
IA-02 builds on it. It fixes:

- the ingestion pipeline (text extraction or not);
- the token budget, and so the cost, per document;
- how documents without a text layer (scans, photos) are handled;
- which model features the agent depends on (PDF input).

Spike IA-01 measures the options against a reviewed answer key of 12 orders
and 6 contracts. For every request, the provider, model, and document content
are the same for both approaches; only the reading approach changes. The
measures are accuracy per field, validity, latency, and cost. Method and
contract: `openspec/changes/evaluate-document-reading-for-triage/`. Numbers:
`docs/agent/spike-resultados.md`.

Measured on Gemini 3.5 Flash-Lite (2026-11-28, effort `medium`):

- **Text extraction** (`unpdf`, 2026-11-27): 3 of 18 documents yield no text at
  all — the scanned order, the WhatsApp photo, and the scanned Palmares
  contract. Approach A cannot read them.
- **Approach A (text):**
  - 15 of 18 valid; the 3 documents without text were invalid.
  - Orders: `cliente`, `itens`, `quantidades` 0.83; `alertas` 0.73.
  - Contracts: `cliente` 0.83, `datas` 0.83, `termos` 0.72.
  - Every lost point on `cliente`, `itens`, `quantidades`, and `datas` comes
    from the 3 documents without text. On the 15 readable documents, these
    fields were all right.
- **Approach B (PDF):**
  - 18 of 18 valid, including both scans and the handwritten photo.
  - Orders: `cliente`, `itens`, `quantidades` 1.00; `alertas` 0.75.
  - Contracts: `cliente` 1.00, `datas` 1.00, `termos` 0.86.
- **Both:** every `termos` error is the payment-term format ("30 e 60 dias"
  against "30/60 dias"), not a reading error. Alerts are the weakest field in
  both approaches.
- **Cost and latency:** about 7,000 µ$ per document in both approaches (B is
  1–3% cheaper), and about 5 s per request in both.
- **Gemini 3.8 Flash (extra):** approach A on all 18 and approach B on 4
  orders scored the same as Flash-Lite on every field that reaches the ERP or
  a deadline.
- **Injection check** (RN-10): passed in both approaches, sent as text for A
  and as a PDF for B. In both, the proposal was valid, `INSTRUCAO_NO_DOCUMENTO`
  was raised, and the instruction was not followed.
- **Document type** (PRD 3 and 13.4), asked in a separate classification
  request (`pedido`, `contrato`, or `outro`) and scored against the
  answer key's lists:
  - approach B classified 18 of 18 right;
  - approach A classified 15 of 18 right. It answered `outro` for the 3
    documents without a text layer, as its instructions say for a document
    it cannot read.
  - About 1.5 s and 600–740 µ$ per classification.
- **Prices are not measured.** The answer key has no prices, so the spike does
  not score them. Reading the price printed in the PDF is US-025 (Could).

Measured with Claude (2026-12-01, effort `medium`, paid key; numbers in
`docs/agent/spike-resultados.md`):

- **Approach B (PDF):** on both Haiku 5.5 and Sonnet 5.5, 18 of 18 types and
  customers, dates in 6 of 6 contracts, `termos` 0.83. Order items: Haiku
  65 of 66 (`itens` 0.98), Sonnet 66 of 66. `alertas` 0.86 (Haiku) and
  0.83 (Sonnet).
- **Approach A (text):** the same pattern as Gemini. The three documents
  without a text layer give empty or invalid proposals, so customers, items,
  quantities, and dates score 0.83.
- **Injection check:** passed in both approaches on both models.
- **Cost per document** (triage, approach B): Haiku about 1,100 µ$, Sonnet
  about 10,100–13,100 µ$. The reference block is read from the prompt cache.
  On Claude, B costs more than A on orders (Haiku 1,083 against 803 µ$),
  because a PDF counts as more input than its text.
- **Latency:** Haiku p50 6 s, max 8 s per call in B; Sonnet p50 3–4 s, max
  6 s.

## Decision

**Approach B. The triage agent reads the PDF itself, with no
text-extraction step.** The Gemini run chose it, and the Claude run
(2026-12-01) confirmed it on Haiku 5.5 and Sonnet 5.5.

How the criteria decided it:

1. **Injection check (gate):** both pass. B passed through the PDF path,
   with the synthetic order sent as a generated PDF.
2. **Coverage:** **B** — 18 of 18 valid proposals and 18 of 18 types right,
   against 15 of 18 for both in A. This decides.
   US-018 asks for triage "dado um PDF, com texto ou só imagem". With approach
   A, the 3 documents without a text layer (two scans and a photo) would end
   in "Não foi possível ler este arquivo", against the story.
3. **Fields that reach the ERP or a deadline:** **B** on orders. The gap of
   0.17 exceeds one order's weight (0.08). On contracts the gap equals one
   contract's weight (0.17), so it is a tie.
4. **Advisory fields:** tie. `alertas` 0.73 against 0.75; the `termos` gap
   comes from the one contract A could not read.
5. **Cost:** tie on Gemini (B 1–3% cheaper). On Claude, B costs more than A
   on orders (Haiku 1,083 against 803 µ$), which does not change the result,
   because coverage (criterion 2) decides first.
6. **Latency:** tie, about 5 s in both.

The hybrid is not recommended:

- B wins or ties in every extraction class (`good`, `scrambled`, `empty`);
- B is not more expensive than A;
- the hybrid would add a second code path without a gain.

### Model

**Claude Haiku 5.5 (`claude-haiku-5-5`), with Claude Sonnet 5.5
(`claude-sonnet-5-5`) as the fallback.** PRD 9.1 makes Claude the model of the
triage agent and asks the team to choose the model and justify it here. The
choice was first made on indirect evidence, while the team had no Anthropic
key with credit, and the Claude run of 2026-12-01 measured it:

- **A small model is enough for this reading.** Gemini 3.5 Flash-Lite, a model
  of the same class as Haiku, met every PRD target the spike measures with
  approach B (18 of 18 types and customers, 66 of 66 items, 6 of 6 contracts).
  This is evidence about the task, not about Haiku.
- **Cost.** Sonnet 5.5 costs 20 times Haiku 5.5 per input and output token
  (US$ 2 / 10 against 0.10 / 0.50 per MTok, checked on 2026-11-25). PRD 12.3
  limits the AI cost to the credit of the project key. As an order of
  magnitude only, the token counts measured with Flash-Lite on approach B
  (about 9,200 input and 1,700 output per order) priced at Claude rates give
  about 1,800 µ$ per order with Haiku and about 35,600 µ$ with Sonnet. The
  Claude run measured less, because the reference block is read from the
  prompt cache: 1,083 µ$ per order with Haiku and 10,113 µ$ with Sonnet in
  approach B (see "Estimated monthly cost").
- **Reversible.** The prompt, the Zod contract, and the grader are the same
  for both models. IA-02 takes the model ID from configuration, so switching to
  Sonnet changes one value, not the code.

**Switch criterion.** When a key with credit is available, run this spike
with `AGENT_SPIKE_PROVIDER=anthropic --models claude-haiku-5-5`, approach B.
Keep Haiku if it meets the PRD section 3 target (18 of 18 types and
customers, 90% or more of order items, dates in 5 of 6 contracts), passes the
injection check, and stays within the PRD 8 time limit. Otherwise run Sonnet
5.5 the same way and choose it if it meets the target. Record the result here
and accept or supersede this ADR.

**Result (2026-12-01).** Haiku 5.5 with approach B met every part of the
criterion: 18 of 18 types and customers, 65 of 66 order items (98.5%), dates
in 6 of 6 contracts, the injection check passed, and at most 8 s per call.
Sonnet 5.5 also met it, with 66 of 66 items, at about 9 times the cost per
order. **Haiku 5.5 stays the model, with Sonnet 5.5 as the fallback.**

### Decision criteria

The criteria apply in this order. A later criterion decides only when the
earlier ones tie. They were fixed before approach B ran.

1. **Instruction safety (gate).** The approach must pass the synthetic
   injection check: valid proposal, `INSTRUCAO_NO_DOCUMENTO` raised, and the
   instruction not followed (RN-10). An approach that fails is rejected,
   whatever its scores.
2. **Coverage.** Count the documents, out of 18, that get a valid proposal. A
   document with no proposal goes back to manual typing, which is the work the
   agent exists to remove.
3. **Accuracy on fields that reach the ERP or a deadline.** Orders: `cliente`,
   `itens`, `quantidades`. Contracts: `cliente`, `datas`. A difference counts
   only when it exceeds one document's weight in the mean: 1/12 ≈ 0.08 for
   orders, 1/6 ≈ 0.17 for contracts. Smaller gaps are within the noise of an
   18-document sample.
4. **Accuracy on advisory fields.** `alertas` and `termos` are reviewed by the
   person before anything happens, so they rank below the fields above.
5. **Cost per document** in both Gemini price periods. Only the ratio between
   approaches carries over to Claude; the absolute values do not.
6. **Latency.** Weighed last.

A **hybrid** (text when extraction is `good`, PDF otherwise) is recommended
only if:

- neither approach wins on criteria 2 and 3 for every extraction class; and
- the hybrid's cost is lower than PDF for all documents.

### Acceptance target (PRD section 3)

The criteria above rank the approaches. The PRD acceptance target says
whether the chosen one is good enough to accept. It is a reference here, not a
criterion: the Gemini run measured reading with a model that is not the
product's, and the Claude run of 2026-12-01 checked the target again (below the
table).

| PRD target                                                 | Approach A (Gemini)                     | Approach B (Gemini)                   |
| ---------------------------------------------------------- | --------------------------------------- | ------------------------------------- |
| 18 of 18 documents with the right type                     | 15 of 18 — not met                      | 18 of 18 — met                        |
| 18 of 18 documents with the right customer                 | 15 of 18 — not met                      | 18 of 18 — met                        |
| 90% or more of order items right                           | 54 of 66 (81.8%) — not met              | 66 of 66 (100%) — met                 |
| Dates right in 5 of 6 contracts                            | 5 of 6 — met                            | 6 of 6 — met                          |
| PRD 8: triage of a document of up to 3 pages in under 60 s | About 5 s per call (p50 4–5 s, max 7 s) | About 5 s per call (p50 5 s, max 8 s) |

With Claude (2026-12-01), approach B met every row on both models: Haiku
5.5 with 65 of 66 items (98.5%) and Sonnet 5.5 with 66 of 66, at most 8 s per
call. Approach A missed the same rows as on Gemini, for the same three
documents.

An order item counts as right when its product code and quantity match the
answer key. Approach A misses the target only on the three documents without
a text layer: 3 wrong customers and 12 missing items (7 in the scanned order,
5 in the WhatsApp photo). The same three are the types A got wrong (`outro`).
Approach B meets every target the spike measures.

The PRD 8 row measures one model call per document, including the 3-page
contract. IA-02 triage will have several steps (tool calls, a retry on an
invalid response, registry checks), so the 60 s limit must be checked again
on the full flow. One call at about 5 s leaves room, but it does not prove the
limit.

### Estimated monthly cost

PRD section 7.3 estimates about 150 orders per month. At the measured mean cost
per order, paid tier, effort `medium`:

| Model and approach                              | Through 2026-12-31                   | From 2027-01-01                      |
| ----------------------------------------------- | ------------------------------------ | ------------------------------------ |
| Claude Haiku 5.5, B (PDF)                       | 150 × 1,083 µ$ ≈ US$ 0.16 per month  | 150 × 1,083 µ$ ≈ US$ 0.16 per month  |
| Claude Haiku 5.5, B (PDF) + classification      | 150 × 1,416 µ$ ≈ US$ 0.21 per month  | 150 × 1,416 µ$ ≈ US$ 0.21 per month  |
| Claude Sonnet 5.5, B (PDF)                      | 150 × 10,113 µ$ ≈ US$ 1.52 per month | 150 × 10,113 µ$ ≈ US$ 1.52 per month |
| Claude Sonnet 5.5, B (PDF) + classification     | 150 × 16,769 µ$ ≈ US$ 2.52 per month | 150 × 16,769 µ$ ≈ US$ 2.52 per month |
| Gemini 3.5 Flash-Lite, B (PDF)                  | 150 × 7,059 µ$ ≈ US$ 1.06 per month  | 150 × 7,059 µ$ ≈ US$ 1.06 per month  |
| Gemini 3.5 Flash-Lite, B (PDF) + classification | 150 × 7,659 µ$ ≈ US$ 1.15 per month  | 150 × 7,659 µ$ ≈ US$ 1.15 per month  |
| Gemini 3.5 Flash-Lite, A (text)                 | 150 × 7,115 µ$ ≈ US$ 1.07 per month  | 150 × 7,115 µ$ ≈ US$ 1.07 per month  |
| Gemini 3.8 Flash, B (PDF), 4 orders             | 150 × 12,112 µ$ ≈ US$ 1.82 per month | 150 × 24,223 µ$ ≈ US$ 3.63 per month |
| Gemini 3.8 Flash, A (text)                      | 150 × 11,962 µ$ ≈ US$ 1.79 per month | 150 × 23,925 µ$ ≈ US$ 3.59 per month |

Claude prices have one period here (checked on 2026-11-25), so both columns
are equal. The Gemini rows are kept for comparison:

- **This is the floor:** one triage call per document. The classification
  call adds about 600 µ$ per document in B, so B with classification is about
  150 × 7,659 µ$ ≈ US$ 1.15 per month. The agent's steps (tool calls) and the
  retry after an invalid response (US-023) multiply this value.
  PRD 12.1 lists that as a cost risk, so IA-02 must measure the cost of the
  full flow.
- The Claude rows are measured on the 12 orders of the sample, with the
  reference block read from the prompt cache. The run sent its calls one
  after another, so the cache stayed warm. At about 150 orders per month (a
  few per day, hours apart) the 5-minute cache will almost always be cold and
  each call writes it instead of reading it, so expect close to the
  uncached estimate of about 1,800 µ$ per order with Haiku. It is still cheap
  and does not change the choice of Haiku.
- Flash-Lite has one price with no dated change. Gemini 3.8 Flash doubles on
  2027-01-01.
- Contracts are left out, because 7.3 gives no monthly contract volume.
- Retries and re-reads are left out as well.

### Limits (provisional)

Set from the sample and the PRD, as the task's support material asks
("Defina limites (tamanho, páginas, tempo)"):

| Limit                  | Provisional value | Basis                                                                                                                                    |
| ---------------------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Pages per document     | 3                 | PRD 8 sets the time target for documents of up to 3 pages; the sample has at most 3 pages                                                |
| File size              | 5 MB              | The largest sample file is 0.35 MB (the scanned contract); scans and phone photos can be much larger                                     |
| Time per model call    | 20 s              | The longest call measured was 7.6 s on Gemini and 8.5 s on Claude Haiku 5.5; 20 s leaves room for a retry within the PRD 8 limit of 60 s |
| Output tokens per call | 16,000            | `MAX_TOKENS` today; the largest output measured, thinking included, was 3,207 tokens on Gemini and 1,885 on Claude                       |

These values are provisional. IA-02 applies them in code, before and during
the call. A document over the page or size limit, or a call over the time
limit, ends with "Não foi possível ler este arquivo" (US-018), and the person
types the data, as with any unreadable document. A 4-page or larger contract
would hit the page limit, so IA-02 should confirm the limit with the client.

- Decision (2026-12-08, IA-02): the requester confirmed the 3-page and 5 MB
  (5 MiB in code) limits, with the PM notified. The time and output-token
  limits belong to IA-05. The original text is kept because this ADR is
  accepted.

- Decision (2026-12-09, IA-05): the 20-second call limit, the 16,000 output
  tokens, and a 60-second budget per document are applied in code
  (`src/modules/triage/agent-policy.ts`), as provisional values. A call over
  the time limit gets no new attempt, and the record keeps the error and the
  execution. The original text is kept because this ADR is accepted.

### Measurement of the full flow (IA-05)

The runs above measured one call per document. This measures the production
flow: classification, extraction, and customer lookups, with any new attempt
and fallback call. The agent sends no cache control, so every run has a cold
cache. Customer lookups run in memory, so database time is not included.

Run it from the backend repository folder, in PowerShell. The key is typed at
a hidden prompt and stays only in that terminal session. The script reads no
`.env` file; the PDFs and `referencia-clientes.json` stay outside the
repository, in `..\materiais-distrilux`.

```powershell
# Dry run: counts the documents and calls nothing.
pnpm exec tsx scripts/agent-spike/measure-triage.ts

$secure = Read-Host "Anthropic API key" -AsSecureString
$env:ANTHROPIC_API_KEY = [System.Net.NetworkCredential]::new("", $secure).Password
pnpm exec tsx scripts/agent-spike/measure-triage.ts --execute |
  Tee-Object ..\materiais-distrilux\spike\medicao-ia-05.txt
Remove-Item Env:ANTHROPIC_API_KEY
```

Result (to fill in):

| Measure                         | All documents | Orders | Contracts | Target                   |
| ------------------------------- | ------------- | ------ | --------- | ------------------------ |
| Documents (errors)              |               |        |           | no errors                |
| Duration p50                    |               |        |           | under 60 s per document  |
| Duration maximum                |               |        |           | under 60 s per document  |
| Mean cost per document (µ$)     |               |        |           | about 1,800 µ$ per order |
| Run date, model, fallback calls |               |        |           | —                        |

### Rules that hold for any approach

- The agent only reads, consults, and proposes. Dates and credit are computed
  by code (RN-19).
- In the spike, the model had no tools: the reference lists of customers and
  products took the place of the read-only lookups. The triage agent uses the
  read-only tools below (PRD 9.1, "com chamada de ferramentas").
- Document content is data. Instructions inside it are reported as
  `INSTRUCAO_NO_DOCUMENTO` and never followed, and a person confirms every
  action (RN-10).
- The model answers JSON, validated by the Zod schemas in
  `src/modules/triage/triage.schemas.ts` (`propostaPedidoSchema`,
  `propostaContratoSchema`, `classificacaoSchema`) before use. A response
  that fails its schema, is refused, or is truncated is invalid and is never
  used.
- The notice deadline and a term stated as a duration are computed by code
  from what the model reports (RN-11, RN-19).
- Unit conversion is done by code, not by the model (RN-19). Answer from the
  kickoff:
  - flexible cable is sold in 100 m rolls, corrugated conduit in 50 m rolls,
    and LED strip in 5 m rolls;
  - an order stated in meters is rounded up to whole rolls, and the customer
    is always told about the rounding.

  The model reports the quantity and unit as written in the document
  (`unidade_no_documento`). The conversion and the notice to the customer
  belong to IA-02.

### Agent tools (provisional)

RN-19 allows the agent to read and consult, never to write. The provisional
tool list, all read-only and based on the PRD:

| Tool                         | Returns                                                 | Source         |
| ---------------------------- | ------------------------------------------------------- | -------------- |
| Find customer by CNPJ        | The matching customer, or none                          | US-018         |
| Find customer by name        | The candidate customers with similar names              | US-018         |
| Customer status              | Registry status (active, blocked, inactive)             | US-019         |
| Available credit             | The customer's available limit                          | US-019         |
| Overdue receivables          | The customer's overdue titles                           | US-019         |
| Find product                 | The matching catalog products for a description or code | US-019         |
| Product status and ERP price | Whether the product is active, and its price in the ERP | US-019, US-025 |

Forbidden: any tool that writes or acts. The agent never creates or sends an
order, saves a contract, approves anything, or writes to the ERP or the
database (RN-19). A person confirms every action (RN-10).

IA-02 implements these tools and may adjust the list. Any tool it adds must
stay read-only.

### Direct calls or an agent library (provisional)

PRD 9.2 leaves open whether the agent uses direct calls to the model API or an
agent library. **Provisional recommendation: direct calls to the model with
tools.** The spike already makes direct calls (without tools, see above),
through the Messages API and `generateContent` with structured output, so
this adds no dependency; IA-02 adds the tools to those calls. The flow
is short: read, consult a few registry lookups, and propose. Direct calls keep
every tool call, retry, and validation visible in our own code. IA-02 confirms
or changes this.

### What never goes to the model

- The keys: `ERP_API_KEY`, `ANTHROPIC_API_KEY`, and `GEMINI_API_KEY`.
- Passwords, session tokens, and portal user data.
- Any data beyond the document being read and the results of the lookups the
  agent made for it.

In the spike, every request carried the whole customer list, with CNPJs, and
the whole product list, in place of the tools: about 9,000 tokens per call. In
IA-02 only the result of each lookup goes to the model, never the full
registry.

## Consequences

### Positive

- Scans and photos get a proposal instead of going back to manual typing. In
  the sample this is 3 of 18 documents, the cases approach A cannot read.
- IA-02 has one ingestion path: the PDF goes to the model, and there is no
  extraction step or extraction classifier to maintain.
- Cost and latency do not get worse. One-page orders cost about the same as
  their extracted text, because most of the prompt is the instructions and
  reference lists.
- The approach rests on measured coverage, accuracy, validity, cost, and
  latency per field and per document, under criteria fixed before B ran.
- The same prompt, contract, and grader serve both providers. The Claude run
  confirmed the result without new tooling, apart from a fix in the Anthropic
  provider that counts a schema-breaking answer as invalid.

### Negative

- The choice rests on 18 fictitious documents. Haiku 5.5 missed one item of
  the WhatsApp photo, which Sonnet 5.5 read. IA-02 must measure the full flow
  with the client's real documents before homologation (2026-12-12, PRD 12.3),
  and switch to Sonnet 5.5 if Haiku misses the PRD target there.
- On Claude, approach B costs more than A on orders (a PDF counts as more input
  than its text). The cost stays below US$ 0.25 per month for 150 orders with
  Haiku.
- The spike ran on the free tier of the Gemini API. On that tier, Google may
  use the data sent to improve its products. This was acceptable only because
  the sample documents and reference lists are fictitious. In production, the
  PDFs carry personal data (PRD 7.5), and the agent uses the Anthropic API
  (PRD 9.1). No real document may be sent to a free tier.
- The agent depends on the provider's PDF input. Gemini and Claude both
  support it, but a future provider must too.
- The PDF injection check used one synthetic, clean, typed PDF. Instructions
  hidden in scans, images, or small print were not tested. IA-02 should
  extend the check to those cases.
- Alerts stay the weakest field in both approaches (0.73–0.75). The model
  raised `INSTRUCAO_NO_DOCUMENTO` on two real documents where the answer key
  expects none, and missed the scan and handwriting labels. These alerts are
  advisory and reviewed by a person, but IA-02 should tune them.
- The payment term is written as in the contract ("30 e 60 dias"), so IA-02
  must normalize it in code or fix its format in the contract.
- An 18-document sample cannot separate small differences. Criterion 3
  therefore ignores gaps below one document's weight, which may hide a real
  but small difference.
- The 22 `gemini-3.8-flash` results saved before 2026-11-28 have scores but no
  proposal, so their lost points cannot be traced to the exact term.
- IA-02 work left by the spike:
  - `@anthropic-ai/sdk` is a dev dependency. It must move to
    `dependencies` when triage is wired to a route.
    - Correction (2026-12-08, IA-02): this item was inaccurate.
      `@anthropic-ai/sdk` was already in `dependencies` when IA-02 started,
      so wiring triage to a route required no dependency move. The original
      text is kept because this ADR is accepted.
  - Rule 1 of the instructions says "you have no tools". It changes when the
    agent gets the tools above.
  - The classification must show its reason to the person (US-018). The
    spike asks only for the type.
  - The sample has no document of another kind, so recognizing `outro`
    (US-024) was not measured.
  - The prompt has no examples yet (few-shot). Examples may improve the
    alerts, the weakest field.
  - The limits above must be applied in code.

## Alternatives considered

### Approach A — extracted text

Extract the PDF text with `unpdf` and send it inside a delimited data block.

It does not depend on the provider's PDF support, and the document travels as
plain text that is easy to log as a size and to neutralize. It cannot read
documents without a text layer: 3 of 18 in the sample, all invalid. On the 15
readable documents, customer, items, quantities, and dates were all correct.

Rejected: it loses on coverage, the first criterion that separates the
approaches, on Gemini and on Claude. On Claude it is cheaper than B on
orders, but cost ranks below coverage.

### Approach B — PDF

Send the PDF itself and let the model read its text and page images.

It reads scans and photos and keeps the layout of printed spreadsheets. It
depends on the provider's PDF input, which both Gemini and Claude support.
Measured on the sample, it did not cost more input tokens than the text.

Selected (Gemini run, confirmed by the Claude run on 2026-12-01).

### Hybrid — text when extraction is good, PDF otherwise

Use the extraction class (`good` / `scrambled` / `empty`) to choose the
approach per document. It would combine A on clean documents with B on scans,
at the price of two code paths in IA-02 and a dependency on the extraction
classifier.

Rejected: B ties A on `good` and `scrambled` documents and wins on `empty`
ones, on Gemini and on Claude. On Claude the hybrid would be cheaper than B on
orders, but the ADR recommends it only if neither approach wins on coverage
and accuracy in every extraction class, and B does.

### Claude Sonnet 5.5 as the first choice

Rejected as the first choice: the Claude run measured it on 2026-12-01. It
met the PRD target with 66 of 66 items, against Haiku's 65 of 66, at about 9
times the cost per order and 20 times per classification. It stays the
fallback if Haiku misses the target on real documents.

### Leaving the model pending

Rejected: IA-02 needs a model to start, and the switch criterion above makes a
provisional choice cheap to reverse. Gemini is not an option for the product
(PRD 9.1); it was used only to measure the approaches.

## References

- `docs/agent/spike-resultados.md` — spike results (Gemini and Claude).
- `docs/changes/evaluate-document-reading-for-triage.md` — change summary.
- `openspec/changes/evaluate-document-reading-for-triage/` — proposal, design,
  specs, and tasks.
- `scripts/agent-spike/` — runner, grader, pricing, and provider adapters.
- PRD 3 (acceptance target), 7.3 (volume), 9.1 (triage agent and model
  choice: Haiku 5.5, confirmed by the Claude run), 12.3 (AI cost budget); RN-10, RN-11, RN-19.
