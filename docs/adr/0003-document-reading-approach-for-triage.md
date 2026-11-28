---
title: ADR-0003
status: proposed
date: 2026-11-28
owners: [Gabriel Freitas de Albuquerque]
tags: [triage, ai-agent, documents]
supersedes: null
superseded_by: null
---

# 0003: Document reading approach for the triage agent

> **Proposed, provisional (Gemini).** The numbers come from `gemini-3.8-flash`,
> run on the free tier while the Anthropic key is pending, as authorized by the
> PM with fictitious data. They inform the reading approach, not the model. The
> Claude model choice (PRD 9.1) stays pending until the Anthropic key arrives
> and the Claude run completes. The recommendation is open until approach B has
> run on all 18 documents (TODO).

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

Facts already measured:

- **Text extraction** (`unpdf`, 2026-11-27): 3 of 18 documents yield no text at
  all — the scanned order, the WhatsApp photo, and the scanned Palmares
  contract. Approach A cannot read them.
- **Approach A** (Gemini, provisional, 18/18 run):
  - Orders: `cliente`, `itens`, `quantidades` 0.83; `alertas` 0.64.
  - Contracts: `cliente` 0.83, `datas` 0.83, `termos` 0.72.
  - Every lost point on `cliente`, `itens`, `quantidades`, and `datas` comes
    from the 3 documents without text, which were invalid. On the 15 readable
    documents these fields scored 1.
  - Mean cost per document: 11,962 µ$ (orders) and 14,525 µ$ (contracts)
    through 2026-12-31, doubling from 2027-01-01.
- **Approach B** (Gemini, provisional): TODO — numbers once all 18 documents
  have run.
- **Injection check** (RN-10): TODO.
- **Document type is not measured.** The spike tells the model whether the
  document is an order or a contract, so it measures reading, not
  classification. Measuring the type is left to IA-02.

## Decision

**Recommended approach: TODO** — set after approach B has run, by applying the
criteria below to the provisional Gemini numbers. The recommendation stays
provisional until the Claude run confirms it with the chosen Claude model.

### Decision criteria

The criteria apply in this order. A later criterion decides only when the
earlier ones tie.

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
6. **Latency.** Weighed last. Gemini 503 "high demand" retries during the run
   inflated wall-clock times, so latency is reported but cannot decide alone.

### Acceptance target (PRD section 3)

The criteria above rank the approaches. The PRD acceptance target says
whether the chosen one is good enough to accept. It is a reference here, not a
criterion: the spike measures reading with a provisional model, and the target
is checked again with Claude.

| PRD target                                 | Approach A (Gemini, provisional) | Approach B (Gemini, provisional) |
| ------------------------------------------ | -------------------------------- | -------------------------------- |
| 18 of 18 documents with the right type     | Not measured (IA-02)             | Not measured (IA-02)             |
| 18 of 18 documents with the right customer | 15 of 18 — not met               | TODO                             |
| 90% or more of order items right           | 54 of 66 (81.8%) — not met       | TODO                             |
| Dates right in 5 of 6 contracts            | 5 of 6 — met                     | TODO                             |

An order item counts as right when its product code and quantity match the
answer key. Approach A misses the target only on the three documents without
a text layer. Those three hold the 3 wrong customers and the 12 missing items
(7 in the scanned order, 5 in the WhatsApp photo). On the 15 readable
documents, every customer, item, and quantity was right.

### Estimated monthly cost (provisional, Gemini)

PRD section 7.3 estimates about 150 orders per month. At the measured mean cost
per order of `gemini-3.8-flash`, paid tier, effort `medium`:

| Approach | Through 2026-12-31                   | From 2027-01-01                      |
| -------- | ------------------------------------ | ------------------------------------ |
| A (text) | 150 × 11,962 µ$ ≈ US$ 1.79 per month | 150 × 23,925 µ$ ≈ US$ 3.59 per month |
| B (PDF)  | TODO                                 | TODO                                 |

These are Gemini prices and provisional. They do not estimate the Claude
cost, which is measured in the Claude run. Contracts are left out because 7.3
gives no monthly contract volume. Retries and re-reads are left out as well.

A **hybrid** (text when extraction is `good`, PDF otherwise) is recommended
only if:

- neither approach wins on criteria 2 and 3 for every extraction class; and
- the hybrid's cost is lower than PDF for all documents.

### Rules that hold for any approach

- The agent only reads, consults the reference lists, and proposes. It has no
  tools, and dates and credit are computed by code (RN-19).
- Document content is data. Instructions inside it are reported as
  `INSTRUCAO_NO_DOCUMENTO` and never followed, and a person confirms every
  action (RN-10).
- Every response is validated against the proposal contract before use. An
  invalid one is never used.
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

## Consequences

### Positive

- The approach rests on measured coverage, accuracy, validity, cost, and
  latency per field and per document, not on impressions.
- The criteria are fixed before the approach B numbers are known, so the
  numbers cannot shape the criteria.
- The same prompt, contract, and grader serve both providers. The Claude run
  can confirm or overturn the provisional result without new tooling.
- Whatever approach is chosen, scans and photos are a known, measured case,
  not a surprise in production.

### Negative

- The recommendation is provisional (Gemini). The Claude run is still
  required, and it may change the choice.
- IA-02 cannot fix its ingestion pipeline until the recommendation is set.
- An 18-document sample cannot separate small differences. Criterion 3
  therefore ignores gaps below one document's weight, which may hide a real
  but small difference.
- The free-tier run takes several days (20 requests per day, frequent 503s).
  Latency numbers are inflated and not usable for sizing.
- The 22 results saved before 2026-11-28 (all of approach A and the first 4
  of approach B) have scores but no proposal. A lost point there can be
  traced to a field group (for example, one of the six contract terms) but
  not to the exact term. Later results also save the proposal, outside the
  repository.

## Alternatives considered

### Approach A — extracted text

Extract the PDF text with `unpdf` and send it inside a delimited data block.

It does not depend on the provider's PDF support, and the document travels as
plain text that is easy to log as a size and to neutralize. It cannot read
documents without a text layer: 3 of 18 in the sample, all invalid. On the 15
readable documents, customer, items, quantities, and dates were all correct.

Selected or rejected: TODO.

### Approach B — PDF

Send the PDF itself and let the model read its text and page images.

It can read scans and photos and keeps the layout of printed spreadsheets.
The cost is more input tokens per page, and it depends on the provider's PDF
input, which both Gemini and Claude support.

Selected or rejected: TODO.

### Hybrid — text when extraction is good, PDF otherwise

Use the extraction class (`good` / `scrambled` / `empty`) to choose the
approach per document. It may combine A's cost on clean documents with B's
coverage on scans. The price is two code paths in IA-02 and a dependency on
the extraction classifier, whose `scrambled` class currently reflects the term
matcher more than the text (see the caveat in `spike-resultados.md`).

Selected or rejected: TODO.

### Choosing the model in this ADR

Not done here. The Claude model (Haiku 5.5 or Sonnet 5.5, PRD 9.1) is chosen
when the Anthropic key arrives and the same spike runs with
`AGENT_SPIKE_PROVIDER=anthropic`. Gemini was used only to measure the
approaches meanwhile.

## References

- `docs/agent/spike-resultados.md` — spike results (provisional, Gemini).
- `docs/changes/evaluate-document-reading-for-triage.md` — change summary.
- `openspec/changes/evaluate-document-reading-for-triage/` — proposal, design,
  specs, and tasks.
- `scripts/agent-spike/` — runner, grader, pricing, and provider adapters.
- PRD 9.1 — triage agent and model choice (pending); RN-10, RN-11, RN-19.
