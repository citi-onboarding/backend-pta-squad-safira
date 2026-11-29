# Proposal: Keep query values out of database error logs

## Why

An unexpected error is logged whole, with its message and stack. A database client error message repeats the query that failed, with its values: a validation error during `GET /clientes?busca=11222333000181` writes `contains: "11222333000181"` to the log. Search terms, CNPJs, and client data then reach the logs that the request serializer keeps them out of, against the repository rule "Never log bodies, credentials, cookies, tokens, or personal data". The review of BACK-05 (pull request #19) raised it.

## What changes

- When a database client error is logged (an unhandled request error, a failed ERP synchronization run, or a failed shutdown), the log line SHALL keep the error type, the database error code when there is one, and the stack frames, and MUST NOT keep the error message or the query values.
- Other errors are logged as before.
- The response to the client does not change: it stays the generic 500 problem.

## Impact

- Business: none.
- API: none. No route, status, or problem body changes; `openapi.json` does not change.
- Database and migrations: none.
- Security: search terms, CNPJs, and other query values no longer reach the logs through database errors.
- Observability: database error lines lose the message; the type, code, and stack frames still locate the failing call.
- Documentation: change summary in `docs/changes/`.

## In scope

- The three places that log an error object, and unit tests for each kind of database client error.

## Non-goals

- Redacting messages of errors that are not database client errors, such as programming errors or ERP errors, which do not repeat query values.
- Changing the log level, format, or destination.
