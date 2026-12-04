---
change_id: add-authentication-and-users
date: 2026-11-25
status: shipped
owners: [Luana Allatta Guerra]
tags: [security, authentication, users, back-01]
related_adrs: [ADR-0002]
openspec_change: openspec/changes/archive/2026-12-04-add-authentication-and-users/
---

# Authentication and user management (BACK-01)

## Objective

Know who is signed in and what that person may do on every route of the portal (PRD 4.2), and let the administrator manage users.

## Change made

- `src/modules/auth/`: sign-in with email and password, sign-out, and the current user. Same error for an unknown email and a wrong password; at most 10 sign-in attempts per minute per IP address.
- `src/modules/users/`: list, create, and update users and reset a password, for the administrator only. At least one active administrator always remains.
- `src/shared/http/require-role.ts`: the session cookie, the authentication middleware that loads the user from the database on every request, the role guard (401 without a session, 403 with the wrong role), and the salesperson portfolio rule (RN-08) used by the client and order routes.
- `src/shared/security/`: the signed session token and argon2id password hashing (ADR-0002).
- `prisma/seed.ts`: hashes the seed passwords with the same function and reads them from the environment.

## Resulting behavior

- A user signs in and gets an HttpOnly, SameSite=Lax cookie that expires after 8 hours without use and is renewed on every authenticated request.
- An inactive user cannot sign in, and a deactivated or re-roled user is affected on the next request, because the role and active flag come from the database.
- Emails are compared trimmed and in lowercase; new passwords have at least 8 characters.
- A salesperson sees only the clients of their own salesperson code; the sales manager and finance see every client; the administrator and a salesperson without a code see none.

## Impact

- API: `/auth` and `/users` routes in `openapi.json`. Every later protected route uses the authentication middleware and the role guard.
- Database: no migration; uses `Usuario`.
- Known limitation: a cookie copied before sign-out stays valid until it expires (ADR-0002).

## Validations executed

Recorded in `openspec/changes/archive/2026-12-04-add-authentication-and-users/tasks.md`: `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm test:integration`, `pnpm build`, and `openspec validate add-authentication-and-users --strict`, in both review rounds of pull request #13.

## Related artifacts

- Proposal, design, specs, and tasks: `openspec/changes/archive/2026-12-04-add-authentication-and-users/`. Main specs: `openspec/specs/access-control/spec.md`, `openspec/specs/user-management/spec.md`
- ADR: `docs/adr/0002-signed-session-token-and-argon2id.md`

## Usage

- `POST /auth/login { email, senha }`, `POST /auth/logout`, `GET /auth/me`.
- `/users` routes with an administrator session.

## Implementation notes

Not applicable.
