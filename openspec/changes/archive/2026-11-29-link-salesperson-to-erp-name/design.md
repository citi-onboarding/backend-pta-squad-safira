# Design: Link a salesperson to the ERP salesperson name

## Context

- The ERP API v3.3.0 sends the client's salesperson as a name in `vendedor`, and the sync (BACK-03) stores it in `Cliente.codigoVendedor`. The ERP has no salesperson code or salesperson list.
- The portfolio (RN-08) compares `Usuario.codigoVendedor` with `Cliente.codigoVendedor` (`clientPortfolioFilter` and `canAccessClient`, BACK-01).
- User management (BACK-01) stores any trimmed text as the salesperson code. The prototype's user form picks "Vendedor no ERP" from a list of ERP names.

## Decisions

- Keep the name as the link and keep the column `codigoVendedor`: no migration, no renamed API property, and the BACK-05 portfolio filter stays as it is.
- Check a new salesperson code against the client salespeople in the portal: `POST /users` with a code, and `PATCH /users/{id}` with a code different from the stored one, answer 422 when no client has that salesperson. The comparison is exact, because the portfolio filter is exact too; accepting another spelling here would still give an empty portfolio.
- The check runs in the users service through a new `UsersRepository.hasClientsOfSalesperson(name)`, which reads `Cliente` with Prisma. The `users` module does not import `sync` or `customers`, like the BACK-05 repository that reads `Usuario` directly.
- A stored code that is not being changed is not checked again, so a salesperson renamed in the ERP can still be edited, deactivated, or given the new name.
- The order of the checks keeps the existing answers: 400 for a salesperson without a code, 409 for a code linked to another user, then 422 for a name no client has.
- The seed uses `Patrícia Lins` for the seeded salesperson and the seeded clients, which matches the ERP name, so a developer's portfolio works after the first sync.

## Rejected alternatives

- A name-to-code table: the ERP has no code to map to, and the table needs the same manual upkeep when the ERP renames a salesperson.
- Case- and accent-insensitive matching: the portfolio filter would still compare exactly; changing it touches BACK-05 and the sync.
- Checking against the ERP on each request: it spends the ERP usage limit and fails when the ERP is down; the synced clients are the portal's copy of the ERP.

## Risks and trade-offs

- [No client synced yet] → a salesperson cannot be created before the first client sync. The API runs the sync when it starts, and the 422 detail says that the name must belong to a synchronized client.
- [ERP renames a salesperson] → that salesperson's portfolio becomes empty until an administrator sets the new name. Detecting it is out of scope.
- [A salesperson without clients in the ERP] → cannot be linked until the ERP gives them a client, which matches RN-08: their portfolio would be empty anyway.

## Compatibility

- Additive: a new 422 answer on two existing routes, documented in `openapi.json`. Existing users keep their codes.
