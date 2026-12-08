## ADDED Requirements

### Requirement: First administrator command

The system SHALL provide `pnpm db:create-admin` to create a personal administrator account on a database with migrations applied and no active administrator. The command SHALL read `DATABASE_URL`, `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` from the environment. The name MUST be trimmed and nonempty. The email MUST be trimmed, normalized to lowercase, and valid by the same rule as user creation. The password MUST have at least 8 characters.

The command MUST create an active `ADMINISTRADOR` with `codigoVendedor: null` and store the password only as a hash. An active administrator or an email already in use by any user MUST prevent creation. A refused operation MUST preserve all existing users and credentials. The command SHALL exit with code 0 on creation and 1 on refusal or invalid configuration. Its messages SHALL be in Portuguese. Success output SHALL contain only the new account's name and email as account data. The command MUST keep the password and hash out of stdout, stderr, and logs.

#### Scenario: Create the first administrator

- **WHEN** an operator runs the command with valid variables on a database with migrations applied and no administrators
- **THEN** the process exits with code 0, reports the new user's name and email in Portuguese, and creates one active `ADMINISTRADOR` with a null salesperson code and a hashed password
- **AND** the created user can sign in with the supplied password

#### Scenario: Normalize the account name and email

- **WHEN** an operator supplies a name with surrounding spaces and an email with uppercase letters and surrounding spaces
- **THEN** the account is created with its trimmed name and trimmed lowercase email, and the success message shows those stored values

#### Scenario: An active administrator already exists

- **WHEN** an operator runs the command with valid variables on a database that already has an active administrator, including a rerun after successful creation
- **THEN** the process exits with code 1 and prints exactly `Já existe um administrador ativo. Crie os outros pela tela de usuários.`
- **AND** all existing users remain unchanged and the active administrator's previous password still works

#### Scenario: Only inactive administrators exist

- **WHEN** the database contains only inactive administrators and the operator supplies valid data with an unused email
- **THEN** the process exits with code 0 and creates a separate active administrator, leaving the inactive accounts unchanged

#### Scenario: Email already belongs to a user

- **WHEN** the database has no active administrator and the supplied email, after normalization, belongs to any user regardless of role or active flag
- **THEN** the process exits with code 1, reports in Portuguese that the email is already in use, and preserves all existing users and credentials

#### Scenario: A concurrent write claims the email

- **WHEN** a different user claims the same normalized email after the command's initial lookup and the uniqueness constraint refuses the administrator insertion
- **THEN** the process exits with code 1, reports the email conflict in Portuguese, and preserves the account that won the race

#### Scenario: Two commands attempt to create the first administrator

- **WHEN** two valid invocations with different unused emails attempt to bootstrap the same database without an active administrator
- **THEN** one exits with code 0 and creates an active administrator, and the other exits with code 1 with the active-administrator refusal message
- **AND** exactly one administrator is created

#### Scenario: A required variable is missing

- **WHEN** any of `DATABASE_URL`, `ADMIN_NAME`, `ADMIN_EMAIL`, or `ADMIN_PASSWORD` is missing
- **THEN** the process exits with code 1, identifies the missing variable in a clear Portuguese message, and creates no account

#### Scenario: Invalid account details

- **WHEN** the supplied name is empty after trimming, the normalized email is invalid, or the password is shorter than 8 characters
- **THEN** the process exits with code 1, explains the invalid field or minimum password length in Portuguese, and creates no account

#### Scenario: Secrets stay out of process output

- **WHEN** the command runs as a child process and either creates an account or refuses the operation
- **THEN** neither the supplied password nor its hash appears in stdout or stderr, and the child process reports the exit code for that outcome

#### Scenario: Run the command from the migration image

- **WHEN** an operator follows the README's Docker instructions after applying migrations and supplies the account variables to the `migrate` service
- **THEN** the command runs using the service's database URL and creates the first administrator without requiring application or ERP configuration
- **AND** the instructions describe this as a one-time bootstrap and direct the operator to the user management screen for later administrators

### Requirement: List ERP salespeople

`GET /users/vendedores-erp` SHALL require an authenticated `ADMINISTRADOR` session. It SHALL return 200 with an array of items shaped as `{ codigoVendedor: string, usuario: { id, nome, ativo, papel } | null }`. The names MUST be distinct values from synchronized `Cliente.codigoVendedor` and ordered alphabetically using `pt-BR` collation, including accented names. Names that are empty after trimming MUST be excluded. Each item's `usuario` SHALL be the user whose stored `codigoVendedor` exactly equals that name, regardless of role or active flag. The occupant's `papel` MUST be a value from the `Papel` enum. A name with no occupying user SHALL have `usuario: null`.

#### Scenario: List distinct names in Portuguese alphabetical order

- **WHEN** an administrator requests the list and synchronized clients include repeated occurrences of `Álvaro Nunes` and an occurrence of `Bruna Dias`
- **THEN** the response is 200 and contains one item per name, with `Álvaro Nunes` before `Bruna Dias` and each name spelled as stored

#### Scenario: Show occupied and available names

- **WHEN** `Álvaro Nunes` is occupied by an active `VENDEDOR` and the synchronized name `Bruna Dias` is unoccupied
- **THEN** the item for `Álvaro Nunes` includes the user's `id`, `nome`, `ativo: true`, and `papel: "VENDEDOR"`, and the item for `Bruna Dias` has `usuario: null`

#### Scenario: Show an inactive occupant

- **WHEN** the user occupying a synchronized name is inactive
- **THEN** the name still lists that user and `usuario.ativo` is `false`

#### Scenario: Show the user who left the salesperson role

- **WHEN** a user is changed from `VENDEDOR` to `GERENTE` and keeps the synchronized name `Bruna Dias`
- **THEN** the item for `Bruna Dias` shows that same user as the occupant with `usuario.papel: "GERENTE"`, regardless of the user's active flag

#### Scenario: Refuse an assignment of an occupied name

- **WHEN** an administrator tries to create another salesperson with a synchronized name occupied by an inactive user or by someone who left the salesperson role
- **THEN** creation returns 409 with `codigo: "VENDEDOR_JA_LIGADO"` and leaves the existing assignment intact

#### Scenario: No synchronized salesperson names

- **WHEN** an administrator requests the list and there are no synchronized client salesperson names
- **THEN** the response is 200 with an empty array

#### Scenario: Exclude blank ERP salesperson names

- **WHEN** an administrator requests the list and synchronized ERP clients have salesperson names `""`, `"   "`, and `"Álvaro Nunes"`
- **THEN** the response is 200 and contains only the item for `Álvaro Nunes`

#### Scenario: User without the administrator role

- **WHEN** an authenticated `VENDEDOR`, `GERENTE`, or `FINANCEIRO` calls the endpoint
- **THEN** the response is 403

#### Scenario: Request without a session

- **WHEN** a caller without a valid session calls the endpoint
- **THEN** the response is 401

#### Scenario: Published list contract

- **WHEN** a consumer reads the generated OpenAPI entry for `GET /users/vendedores-erp`
- **THEN** it documents the 200, 401, and 403 responses, uses an array of `ErpSalesperson` items for 200, and provides a schema-valid example with both an occupied name and a null `usuario`

### Requirement: User errors carry a stable code

User creation and update business errors SHALL use the existing `application/problem+json` format with a stable `codigo`. The strict `UserProblem` schema MUST contain `type`, `title`, `status`, `detail`, `instance`, `requestId`, and `codigo`. The status MUST be 400, 409, or 422 according to the following mapping. The English `detail` explains the error to developers. FRONT-12 SHALL select its displayed text from `codigo`.

| Code                    | Status | Problem type                                                |
| ----------------------- | ------ | ----------------------------------------------------------- |
| `EMAIL_JA_CADASTRADO`   | 409    | `https://distrilux.dev/problems/email-already-registered`   |
| `VENDEDOR_JA_LIGADO`    | 409    | `https://distrilux.dev/problems/salesperson-already-linked` |
| `ULTIMO_ADMINISTRADOR`  | 409    | `https://distrilux.dev/problems/last-administrator`         |
| `VENDEDOR_DESCONHECIDO` | 422    | `https://distrilux.dev/problems/unknown-salesperson`        |
| `VENDEDOR_SEM_CODIGO`   | 400    | `https://distrilux.dev/problems/salesperson-code-required`  |

A supplied `codigoVendedor` that is empty after trimming SHALL count as missing when a request would create or leave a `VENDEDOR` without a code. The response SHALL be 400 with `codigo: "VENDEDOR_SEM_CODIGO"`.

Request validation errors SHALL keep the existing 400 Problem Details shape with `errors` and without `codigo`. OpenAPI SHALL document each coded response using `UserProblem` and show both 400 forms where a route can return request validation and a coded business error.

#### Scenario: Email is already registered

- **WHEN** an administrator submits a valid create request with an email already in use after normalization
- **THEN** the response is 409 with `codigo: "EMAIL_JA_CADASTRADO"` and its problem type, and no user is created

#### Scenario: Simultaneous creation with the same email

- **WHEN** two valid create requests concurrently submit the same unused email
- **THEN** one response is 201 and the other is 409 with `codigo: "EMAIL_JA_CADASTRADO"`, and only one account is created

#### Scenario: Salesperson name is already linked

- **WHEN** an administrator creates or updates a user with a salesperson name already assigned to another user
- **THEN** the response is 409 with `codigo: "VENDEDOR_JA_LIGADO"` and its problem type, and no account is created or changed by the rejected request

#### Scenario: Simultaneous claims to the same salesperson name

- **WHEN** two otherwise valid requests assign the same previously unoccupied salesperson name to different users at the same time
- **THEN** one assignment succeeds, the other returns 409 with `codigo: "VENDEDOR_JA_LIGADO"`, and the name has a single occupant

#### Scenario: Last active administrator is protected

- **WHEN** an administrator tries to deactivate or demote the only active administrator
- **THEN** the response is 409 with `codigo: "ULTIMO_ADMINISTRADOR"` and its problem type, and the account remains an active administrator

#### Scenario: Salesperson name is unknown

- **WHEN** an administrator tries to create a user with a salesperson name that no synchronized client has or assigns such a name in an update
- **THEN** the response is 422 with `codigo: "VENDEDOR_DESCONHECIDO"` and its problem type, and no account is created or changed

#### Scenario: Create a salesperson without a code

- **WHEN** an administrator submits an otherwise valid `POST /users` with `papel: "VENDEDOR"` and an omitted or null `codigoVendedor`
- **THEN** the response is 400 with `codigo: "VENDEDOR_SEM_CODIGO"` and its problem type, and no user is created

#### Scenario: Create a salesperson with a blank code

- **WHEN** an administrator submits an otherwise valid `POST /users` with `papel: "VENDEDOR"` and `codigoVendedor: ""` or `codigoVendedor: "   "`
- **THEN** the response is 400 with `codigo: "VENDEDOR_SEM_CODIGO"` and its problem type, and no user is created

#### Scenario: Update would leave a salesperson without a code

- **WHEN** an administrator changes a user without a salesperson code to `VENDEDOR` without supplying one, or sets the code to null for a user who stays a salesperson
- **THEN** the response is 400 with `codigo: "VENDEDOR_SEM_CODIGO"` and its problem type, and the user remains unchanged

#### Scenario: Update would replace a salesperson code with a blank value

- **WHEN** an administrator sends `PATCH /users/{id}` with `codigoVendedor: ""` or `codigoVendedor: "   "` for a user who stays a `VENDEDOR` and currently has `codigoVendedor: "Bruna Dias"`
- **THEN** the response is 400 with `codigo: "VENDEDOR_SEM_CODIGO"` and its problem type, and the user remains unchanged

#### Scenario: Invalid request data still returns validation details

- **WHEN** an administrator sends a malformed create or update request, such as `POST /users` with `email: "not-an-email"` or `PATCH /users/{id}` with an empty body object `{}`
- **THEN** the response is 400 with the existing validation problem type and field errors, and the response omits `codigo`

#### Scenario: Published coded and validation problems

- **WHEN** a consumer reads the generated OpenAPI responses for the create and update operations
- **THEN** each response that can carry a listed business code references `UserProblem`. The documented 400 responses distinguish it from the existing validation shape. The `codigo` description maps all five codes to their statuses and explains its use for display text
- **AND** the published examples validate against their declared schemas and demonstrate the coded errors and the 400 validation form
