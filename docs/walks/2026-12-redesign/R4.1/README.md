# R4.1 Test-account policy

State: built in part.

- `scripts/prd-fixture-accounts.ts` makes four named fixture accounts (owner,
  member, client, first-time) and the owner's project. Every address ends in
  `@fixture.invalid`. There is no built-in password.
- It refuses any database that is not on this machine and named "scratch"
  (`src/lib/prd-build/scratch.ts`, test `scripts/test/prd-scratch.ts`).
- Used for the signed-in walk of R5 on 10 Dec.

Not done: the member and client are not yet placed on the owner's project,
and no test signs in as them.
