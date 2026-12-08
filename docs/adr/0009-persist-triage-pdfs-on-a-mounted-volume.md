---
title: ADR-0009
status: accepted
date: 2026-12-08
owners: []
tags: [triage, storage, deployment]
supersedes: null
superseded_by: null
---

# 0009: Persist triage PDFs on a mounted volume

## Context

Document review requires reopening the original PDF alongside the persisted
triage result. Attachment bytes need to survive container replacement. IA-02
limits uploads to 5 MiB and analysis to three pages. The existing `Documento`
and `ExecucaoAgente` models already store metadata and the execution trace.

## Decision

Store retained PDFs under `UPLOADS_DIR`, mounted as a writable volume for the
API. Compose provides the mount, and the image creates the default directory
with `node` ownership. The API uses `<documentoId>.pdf` on disk and keeps the
original filename in `Documento.arquivo`.

File intake verifies the PDF signature and parses the document before storage.
Files larger than 5 MiB, non-PDF contents, and unparseable PDFs stay off disk.
Valid, size-compliant PDFs that exceed three pages are retained for review.
The download route checks access to the triage before looking for the PDF.

Write a temporary file and rename it once all bytes are written. The database
creates the document and its execution in a single nested write. Remove a PDF
created by the request only when the write is known to have been rejected and
the document is absent. Preserve it when the outcome is uncertain and log the
document ID for investigation.

## Consequences

### Positive

- The API can serve the original filename and bytes after a container restart
  when the same volume is mounted.
- The database schema stays compatible with existing deployments.
- The authorization check applies equally to result and file access.

### Negative

- Deployment must provision a writable, durable mount. On Railway, a volume
  is mounted at the `UPLOADS_DIR` path; the first deployment must verify that
  the `node` user can write it. The requester accepted this decision on
  2026-12-08, with the PM notified.
- A local volume defines which replicas can retrieve the same files. Storage
  backup, retention, and replacement require operational decisions.
- A filesystem write and a PostgreSQL write cannot share a transaction. An
  ambiguous database failure can leave a PDF that needs reconciliation.

## Alternatives considered

### Store PDF bytes in PostgreSQL

Saving bytes with the document could make the whole write atomic. It would
introduce a new schema and add attachment traffic and storage to PostgreSQL.

### Store PDFs in object storage

Object storage could support independent replicas and lifecycle policies. It
would require a provider, credentials, and a new delivery integration. The
volume meets IA-02's deployment scope using the existing container setup.

## References

- [IA-02 OpenSpec design](../../openspec/changes/add-document-triage/design.md)
- [IA-02 change summary](../changes/add-document-triage.md)
- [ADR 0004: Document reading approach for triage](0004-document-reading-approach-for-triage.md)
