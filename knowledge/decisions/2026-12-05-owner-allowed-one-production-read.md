# The owner allowed one read-only look at production

## Context
The owner asked where their money goes. Dev holds test data only; the real entries are on production. CLAUDE.md says never to run scripts against production, and the connection strings are Vercel Secrets that cannot be read back.

## Options
- A (chosen): the owner pasted the production `app_user` string in chat; read-only SELECTs inside `begin read only`, with the owner's user id in the RLS claims. The string was kept in a private scratch file (deleted afterwards), never in the repo.
- B: the owner pastes query results from the Neon SQL editor. Slower, no exception needed.
- C: Neon MCP in read-only mode on a branch of production.

## Decision
Option A, once, by the owner's explicit instruction. The rule in CLAUDE.md stands for everything else (migrations, tests, writes).

## Consequences
- The pasted `app_user` password is in this session's transcript. It is the production app's own role, so rotating it means resetting it in Neon, updating `DATABASE_URL` in Vercel, then redeploying.
- Nothing was written to production.
