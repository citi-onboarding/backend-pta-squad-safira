---
title: ADR-0003
status: proposed
date: 2026-11-28
owners: []
tags: [triage, ai-agent, documents]
supersedes: null
superseded_by: null
---

# 0003: Document reading approach for the triage agent

> **Draft, provisional (Gemini).** The numbers come from `gemini-3.8-flash`,
> run while the Anthropic key is pending, as authorized by the PM with
> fictitious data. They inform the reading approach, not the model. The Claude
> model choice (PRD 9.1) is pending until the Anthropic key arrives and the
> Claude run completes. Approach B has not run yet, so no approach is
> recommended in this draft.

## Context

The triage agent (PRD 9.1, task IA-02) reads customer purchase orders and supply
contracts sent as PDFs and proposes structured data for a person to confirm.
The documents vary: text PDFs, printed spreadsheets, printed e-mails, scans,
and a photo of a handwritten order. Two ways to give a document to the model
were open:

- **Approach A — extracted text:** extract the PDF text with `unpdf` and send it
  inside a delimited data block.
- **Approach B — PDF:** send the PDF itself and let the model read text and page
  images.

The choice is cross-cutting and hard to reverse once IA-02 builds on it: it
fixes the ingestion pipeline, the token budget per document, and how scans are
handled. Spike IA-01 measures both approaches against a reviewed answer key (12
orders, 6 contracts) for accuracy per field, validity, latency, and cost. See
`docs/agent/spike-resultados.md` for the numbers and
`openspec/changes/evaluate-document-reading-for-triage/` for the method.

Provisional results so far (Gemini 3.8 Flash, effort `medium`, approach A only):

- Orders, 12/12 run: `cliente`, `itens`, and `quantidades` 0.83; `alertas`
  0.64; 2 invalid — the scanned order and the WhatsApp photo, whose extracted
  text is empty.
- Contracts, 3/6 run: `cliente` 1.00, `datas` 1.00, `termos` 0.89; 0 invalid.
- Mean cost per document about 12,000 µ$ (US$ 0.012) through 2026-12-31 and
  about 24,000 µ$ from 2027-01-01, at the paid-tier price.
- Text extraction: 3 of 18 documents yield no text at all (two orders and one
  contract), so approach A cannot read them.

## Decision

Pending. This draft records the evidence gathered so far; the decision is made
when approach B has run on the 18 documents and is compared with approach A,
first with Gemini (provisional) and then with Claude.

Rules that already hold for whichever approach is chosen:

- The agent only reads, consults the reference lists, and proposes; it has no
  tools, and dates and credit are computed by code (RN-19).
- Document content is data: instructions inside it are reported as
  `INSTRUCAO_NO_DOCUMENTO` and never followed, and a person confirms every
  action (RN-10).
- Every response is validated against the proposal contract before use; an
  invalid one is never used.

## Consequences

### Positive

- The decision will rest on measured accuracy, validity, latency, and cost
  per field and per document, not on impressions.
- The same prompt, contract, and grader serve both providers, so the Claude run
  can confirm or overturn the provisional Gemini result without new tooling.

### Negative

- Until approach B runs, the decision stays open and IA-02 cannot fix its
  ingestion pipeline.
- Gemini numbers are provisional and may not carry over to Claude; the Claude
  run is still required before IA-02.
- Approach A, as measured, cannot read documents without a text layer (scans,
  photos): 3 of 18 in the sample.

## Alternatives considered

### Approach A — extracted text

Cheaper per request in principle and independent of the provider's PDF
support, but it loses layout in spreadsheets and has no text for scans and
photos. Measured provisionally above; not selected or rejected yet.

### Approach B — PDF

Gives the model page images as well as text, so it can read scans and photos,
at a higher token cost per page. Not measured yet.

### Hybrid — text when extraction is good, PDF otherwise

Uses the extraction class (`good` / `scrambled` / `empty`) to pick the approach
per document. Considered once both approaches are measured.

## References

- `docs/agent/spike-resultados.md` — spike results (provisional, Gemini).
- `openspec/changes/evaluate-document-reading-for-triage/` — proposal, design,
  specs, and tasks.
- `scripts/agent-spike/` — runner, grader, pricing, and provider adapters.
- PRD 9.1 — triage agent and model choice (pending).
