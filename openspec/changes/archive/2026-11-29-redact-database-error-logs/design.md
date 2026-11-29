# Design: Keep query values out of database error logs

## Context

`problemHandler` (`src/shared/http/problem.ts`) logs every unhandled request error as `{ err: error }`, and pino serializes `err` with its message and stack. `create-app.ts` logs a failed synchronization run the same way, and `server.ts` a failed shutdown. The Prisma client errors (`PrismaClientValidationError`, `PrismaClientKnownRequestError`, `PrismaClientUnknownRequestError`, `PrismaClientInitializationError`, and `PrismaClientRustPanicError`) put the failing call in the message, and a validation error prints its arguments with their values. The stack starts with the same message, so dropping only the message is not enough.

## Decisions

- A function `loggableError(error)` in `src/shared/logging/loggable-error.ts` returns what to put under `err`. For a Prisma client error it returns `{ type, code, stack }`: `type` is the error class name, `code` is the Prisma error code (`P2002`, for example) when the error has one, and `stack` keeps only the stack frames (the lines that start with `at`). For any other value it returns the value unchanged, so pino serializes it as before.
- Prisma client errors are recognized with `instanceof` against the classes exported by the generated client in `src/shared/database/generated/client.ts`. `src/shared/logging` importing `src/shared/database` keeps dependencies inside `src/shared`.
- `problemHandler`, the synchronization `onError` in `create-app.ts`, and the shutdown error in `server.ts` log `{ err: loggableError(error) }`.

## Rejected alternatives

- Dropping the message of every error: programming errors such as a `TypeError` would lose the only text that explains them, and they do not carry query values.
- A pino `redact` path: redaction replaces a field by path, but the values are inside the message text.
- `errorFormat: "minimal"` on the Prisma client: it shortens the message but still prints the arguments of a validation error.

## Risks and trade-offs

- [A database error line has no message] → The type, code, and stack frames still point to the failing call; the request id links it to the request.
- [Prisma adds an error class] → It would be logged whole until added to the list; the list is next to the test that covers each class.

## Compatibility

No API, database, or response change. Rollback is reverting the commit.
