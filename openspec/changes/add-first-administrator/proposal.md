## Why

An installation with an empty user database needs a way to create its first administrator so that person can sign in and create the remaining accounts. FRONT-12 also needs the salesperson names already synchronized from the ERP and stable error codes for its Portuguese messages.

## What Changes

- Add `pnpm db:create-admin` to create one personal administrator account when the database has no active administrator. Document how to run the command from the existing migration image after applying migrations.
- Add administrator-only `GET /users/vendedores-erp` to list distinct synchronized salesperson names and the user occupying each name, including inactive users and users in other roles.
- Add stable `codigo` values to the five user business errors in the existing Problem Details format. Publish the route and error bodies in OpenAPI so FRONT-12 can build its mocks.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `user-management` gains requirements for administrator bootstrapping, ERP salesperson selection, and machine-readable business errors.

## Impact

- **Business.** The deployment operator can bootstrap a personal account for staging or production. The first administrator manages subsequent accounts through the user management screen.
- **API.** Add a read route and documented business error codes. The create and update operations retain their existing success and error status codes.
- **Database.** Use the existing user and client models and the email and salesperson-name uniqueness constraints. Deployment uses the current schema and migrations.
- **Security.** The new list uses the existing administrator-only access control. The operator supplies the initial password in the environment and the database stores its hash.
- **Observability.** The command reports success or refusal in Portuguese while keeping credentials out of output and logs. HTTP errors retain the existing request ID and English developer details.
- **Documentation.** Publish the HTTP contract in the first PR. Include Docker instructions and the FRONT-12 and QA-01 handoff with the implementation.

## In scope

- The first-administrator command, the ERP salesperson lookup, and the five user business error codes.
- Contract examples, automated verification, and a manual check using the migration image on a database with only migrations applied.

## Non-goals

- Last-access tracking, user deletion, and self-service password changes.
- The remaining BACK-01 product questions stay with the PM.
