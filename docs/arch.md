# Architecture

## Stack
layer | choice | why
---|---|---
Framework | Next.js (App Router), TypeScript | Server components for pages, server actions for every write
Package / test | pnpm, Vitest | Owner defaults; unit tests for money, balance and due-date math
UI | Tailwind CSS, shadcn/ui | Tables, dialogs and forms match the Notion-style layout; theme tokens from the design
Fonts | Source Serif 4, Instrument Sans (next/font) | Design spec; loaded from our own domain
Validation | Zod | Every server action validates input before touching the database
Database | Neon Postgres, Drizzle ORM | Typed schema, migrations, and RLS policies defined in the schema
Auth | Neon Auth (Better Auth), Google | Managed sign-in in the same Neon project
PWA | Next.js app/manifest.ts | Installable to the home screen; no offline mode
Hosting | Vercel | Preview per branch, production on main

## Shape
- Pages are server components that read through Drizzle; writes are server actions validated with Zod.
- Every request that touches data gets the signed-in user from Neon Auth, then runs in one transaction on the WebSocket Pool driver,
  connected as a role without BYPASSRLS, with the user's claims set via set_config. RLS does the scoping; queries still filter by user_id.
- Multi-row actions (pay a bill and roll its due date, record a goal transfer) run inside that same transaction.
- Pure functions hold the money logic: balances, progress, budget totals, next due date. They are unit-tested with Vitest.
- Proxy (middleware) sends signed-out users to sign-in.

## Data
All in Neon Postgres. Every table has user_id with RLS policies (Drizzle crudPolicy). Money is integer centavos.
- users / sessions: managed by Neon Auth.
- settings: currency (PHP | USD), setup_done. One row per user, created by first-run setup.
- accounts: name, starting_balance, include_in_net_worth (bool, default true), sender (optional email the bank mails come from). Net worth = sum of included accounts' balances.
- pending_imports: a message waiting to become an entry: source (paste | gmail), external_id (the Gmail id; null for a paste; unique per user), account_id, amount, direction (in | out), date, reference, summary_title (max 60) and summary_detail (max 80), both nullable (the model's short who/what and channel/kind; empty on rows made before T-57), original_text (max 4000), status (pending | confirmed | skipped), entry_id (set when confirmed). A note only: no balance, budget or report reads it. An entry's source is this table joined back through entry_id; look-alikes are computed when /pending loads (`findLookAlike`), not stored.
- ai_usage: one row per model call (model, input and output tokens, feature, the gateway generation id). No cost column: the cost is read back from the generation id or the price list.
- settings.scan_requested_at (nullable): set by the Scan now button, cleared by the script's claim (`claimScan`, one atomic update).
- telegram_updates: update_id (primary key), user_id, at; one row per Telegram update the owner sent, so a repeat delivery is ignored. Strangers' updates are never saved.
- bot_drafts: a card the typed bot path shows and waits on (kind log | edit | remove | pending | pay | fund | limit | account-add | account-edit | account-remove, payload, status open | done | cancelled, created_at); nothing is written to the app's tables until Confirm, and a card older than a day no longer confirms.
- ingest_runs: one row per run of the Gmail script (kind nightly | backfill, new, already saved, failed, read, total, error); the Pending page reads the newest.
- categories: name, kind (spending | income).
- transactions: type (income | expense | transfer), amount, date, account_id, to_account_id (transfers),
  category_id, payee, note, optional bill_id | debt_id | goal_id | installment_id, rolled_cycle_start (on the bill payment that closed a cycle: the cycle_start it replaced, so removing it reopens the cycle). A transfer goes to to_account_id or, for someone outside the accounts, to_name (never both); the latter only lowers the paying account.
- installments: name, monthly_amount, months, paid_before (months), due_day, next_due_date, note (account_id is unused: each payment picks its From account, and paid_to is a label). Paid = paid_before + linked expenses; each payment is an expense with installment_id.
- bills: name, amount, next_due_date, repeat (weekly | biweekly | monthly | quarterly | yearly).
- note (optional text, max 200) also sits on bills, debts and goals.
- debts: name, total, deadline, paid_before, direction (owe | owed). A repayment received on an owed debt is an income transaction with debt_id; the direction can't change once the debt has transactions.
- goals: name, target, deadline, set_aside_before ("Already saved"). A goal is a jar: its one figure is `goalSetAside` (set_aside_before + transfers whose For is the goal). account_id, saved_before and transactions.goal_id are unused (T-23 folded them into set_aside_before and set_aside_goal_id).
- budget_months: month (first of the month), category_id, budget (null = limit removed). A row is written when a limit is set or changed; a month’s limit is the latest row at or before it.
Balances, progress and budget spent are computed from transactions, never stored.

## Deploy
Vercel: production from main, a preview per branch. Neon: a production branch and a dev branch (local work and tests; see the 2026-11-14 decision).
Live at https://keep-tabs-on-murex.vercel.app (Vercel picked the suffix; `keep-tabs-on.vercel.app` belongs to someone else). Production env vars (`DATABASE_URL`, `NEON_AUTH_BASE_URL`, `NEON_AUTH_COOKIE_SECRET`) are set in Vercel for the Production scope only; no Preview vars, since work happens on main.
Neon Auth on the production branch trusts that URL and localhost, and uses Neon's shared Google app, so there is no Google redirect to register. A new URL needs `neonctl neon-auth domain add`.
Migrations run in the Vercel build (`vercel.json`: `pnpm db:migrate && pnpm build`), so they apply before the new code goes live; `DATABASE_OWNER_URL` (direct, unpooled) is set for the Production scope only, and the app uses the restricted role's pooled URL. Migrations stay additive; read the generated SQL before committing.
GitHub Actions (`.github/workflows/ci.yml`) runs lint, test and build on pull requests and pushes to main; Vercel deploys.

## Versions
- Node 22.23.3, pnpm 12.18.0
- next 16.4.5, react / react-dom 19.3.1, typescript 5.9.3
- ai 7.1.14 (AI SDK; `mistral/mistral-5-nano` through AI Gateway in `lib/extract.ts`, on the free credit; Claude Haiku 5.5 is the alternative)
- @neon/auth 0.8.2, drizzle-orm 0.45.4, @neondatabase/serverless 1.2.0
- drizzle-kit 0.31.11, zod 4.6.7, next-themes 0.4.6
- tailwindcss / @tailwindcss/turbopack 4.3.5
- shadcn 4.23.0 (CLI, radix base): radix-ui 1.8.1, cn 0.5.2, class-variance-authority 0.7.1, lucide-react 1.70.0
- vitest 5.1.0, eslint 9.39.5, eslint-config-next 16.4.5
- @types/node 22.20.5, @types/react / @types/react-dom 19.3.0

## Risks
- Neon Auth is young and recently rebuilt on Better Auth; its packages and APIs may change. Mitigation: keep auth in one module.
- RLS depends on every query going through the per-request transaction helper; a stray owner-role connection would bypass it.
- Budget history depends on reading the latest limit row at or before each month; never read a category’s limit without the month.
- Dates and "this month" must use the user's timezone (Asia/Manila) rather than the server's UTC.

## AI
An email or pasted message is read by `lib/extract.ts` (AI SDK `generateText` with a Zod output) through Vercel AI Gateway. Locally the key is `AI_GATEWAY_API_KEY` in `.env.local`; on Vercel nothing is set, the app signs in with OIDC (a key there would override it). The key has a monthly budget; a team or project budget for production is set in the Vercel dashboard. The model only returns amount, direction, date, reference and a short title and detail for the list; code checks them and parses the amount, and decides whether a row is made.

Gmail reaches the app through four routes under `app/api/ingest/` (`POST /api/ingest` one email, `GET /api/ingest/senders`, `POST /api/ingest/runs` a run report, `POST /api/ingest/scan-request` the Scan now check: claims and clears the request, answers `{requested}`), all behind one shared secret (`Authorization: Bearer`, constant-time compare; 503 when `INGEST_SECRET` or `INGEST_USER_ID` is unset) and acting as the one owner id in `INGEST_USER_ID`. `proxy.ts` leaves them out of the sign-in redirect. The caller is a Google Apps Script in the owner's account (`scripts/gmail-forwarder.gs`); the app holds no Google token. `lib/ingest.ts` matches the sender to an account, skips a Gmail id already saved before calling the model, and writes the pending row. A second 15-minute trigger (`checkForScan`) asks that route and runs the same scan when a press waits; a script lock keeps it and the nightly run from overlapping. `ingest_runs` holds one row per script run (new, already saved, failed, read, total) for the Pending page.

The Telegram bot is one route, `POST /api/telegram` (`proxy.ts` leaves it out of the sign-in redirect). The order is the safety: (1) the header `X-Telegram-Bot-Api-Secret-Token` must equal `TELEGRAM_WEBHOOK_SECRET` (constant-time; 401 when wrong, 503 when that, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_OWNER_ID` or `INGEST_USER_ID` is unset); (2) `message.from.id` (or `callback_query.from.id` for a button tap) must equal `TELEGRAM_OWNER_ID`, else 200 with no reply and no write; (3) the update id is saved in `telegram_updates`, and a repeat gets no reply; (4) the three menu buttons (`Accounts`, `Pending`, `This week`, a persistent reply keyboard) are answered from the database with the pages' own functions (`loadBalances`, `loadSetAsideRows`, `weekTotals`), and `/scan` leaves a Scan now request (`requestScan`). `Pending` and the nightly message send one card per pending row (at most 10) with inline buttons: a category per button, Skip, or Same, skip and Import anyway for a look-alike (`findLookAlike`). A tap is a `callback_query` whose `callback_data` is `c|s|a|u:<row>[:<category>]` with each UUID as 22-character base64url (64-byte limit); it saves through `writeEntry` and Undo removes through `removeEntry`, both in `lib/entries.ts` (the bodies of `saveEntry` and `deleteEntry`, shared with the bot, so the >= 0 check is one code path); Undo also returns the pending row to `pending`. A refused save replies "Not saved: <why>" and leaves the row pending. Everything after the secret check answers 200 so Telegram does not retry. Replies are plain `fetch` calls (`sendMessage`, `editMessageText`, `answerCallbackQuery`); no bot library. The app user is `INGEST_USER_ID`. One-time setup: `setWebhook` with the app's HTTPS URL, the secret (`secret_token`) and `allowed_updates=["message","callback_query"]`; without the last one Telegram never sends button taps (T-53).

Typed messages (T-54): any text that is not a menu word or `/scan` goes through `lib/bot-intent.ts`: one `generateText` call (the same model and Gateway as `lib/extract.ts`) that returns a flat intent (log, edit, remove, edit-pending, revise, ask, unknown). The model gets names and small numbers, never ids, and has no write tool; `lib/bot-draft.ts` (pure) turns names and numbers into real ids and builds a draft, which is stored in `bot_drafts` and shown as a card (Confirm, Change account, Edit, Cancel; category buttons when none matched). Only a Confirm tap writes, through `writeEntry` (a new entry, an edit by id, or a pending row with `pendingId`) or `removeEntry`, so the >= 0 check is the same one code path; a refusal replies "Not saved: <why>" and leaves the card open. A question (`ask`) is totalled by code with `weekTotals` over the user's entries, so it equals the This week button's rules; the model writes no digits. Each call writes one `ai_usage` row (feature `bot-intent`); at most 50 calls a day (counted in SQL, Manila midnight), typed input is cut at 500 characters, every typed-path reply at 600. A pending row's title comes from an email, so it is flattened and cut before it reaches the model; the worst a hostile title can do is a wrong card that is cancelled.

Cost and analysis (T-55): `/cost` is a menu word like `/scan`; it makes no model call. `lib/bot-cost.ts` groups today's and this month's `ai_usage` rows by feature and model in SQL (Manila midnight and month start, compared in SQL) and prices them in code from the one table in `lib/ai-price.ts` (USD per million tokens from the Gateway list, checked 2026-12-23; a model with no row shows "no price"). The prices are list prices; the free credit means nothing is charged. "Why am I overspending?" is the intent `analyze`: a second call to the same free Mistral model (the owner has no paid credit) from `lib/bot-analysis.ts`. Its input is a text summary of at most 3,000 characters that code builds with the app's own functions (`monthTotals`, `monthChange`, `spendingByCategory`, `budgetFor`, and each account's balance minus set aside); the top 8 lines per list, and no payee, note or entry text. Code then checks that every number in the reply is in the summary; if not, the bot sends the summary instead. Feature `bot-analysis`, at most 10 a day (counted in SQL), reply cut at 600 characters.

`/help` (also `help` and `/start`) answers the fixed list in `lib/bot-help.ts`: the menu words and one example per typed command. It is a menu word, so it makes no model call and writes no `ai_usage` row; add an example there when a new typed action ships.

Pay and manage (T-56): the typed path also reads `pay` (a bill, a debt or an installment, or money received on a debt owed to the owner), `fund` (add money to a goal), `limit` (a category's budget this month) and `account-add`, `account-edit` and `account-remove`. The model only names things (`item`, `account`, `toAccount`, `category`, `amount`, `balance`, `include`); `lib/bot-manage.ts` turns them into ids and a card, and only a Confirm tap writes, through cores moved out of the server actions so the form and the bot share one code path: `payBill`, `payDebt`, `payInstallment` in `lib/pay.ts`, `setLimit`, `writeAccount`, `removeAccount` in `lib/manage.ts`, and `writeEntry` for a goal (a transfer linked to the goal). So the >= 0 checks, RLS and the app's refusal text are unchanged; a refusal replies "Not saved: <why>" and the card stays open. `lib/bot-pay.ts` loads what each item would cost now (a bill's left this cycle, a debt's left, an installment's month, in SQL) and the account holding most of its set-aside, which a pay card suggests and warns about when another is picked; it confirms, and undoes. A payment from a not-in-net-worth account replies "Recorded. Not counted as spent, it was counted when set aside" first (the existing money rule, no new one). Undo is `z:<draft>`: the finished draft keeps the new entry id (or the old limit), a payment or goal transfer goes through `removeEntry` (which reopens a bill cycle) and a limit goes back as it was. Removing an account shows a card with only Cancel; the next typed message is compared in code with the account's name, and an exact match removes it (refused while entries use it) with no model call. The `bot_drafts.kind` check was widened for the new kinds (migration 0029).

The Google script ends its nightly run with `POST /api/ingest/notify` (the ingest secret), which sends the pending cards and, when this month's net worth check (`netWorthCheck`) is off, one line; it says nothing when both are quiet. `POST /api/ingest/runs` messages the owner when a run reports an `error`, and the counts ("N new, N already saved") when the run was a requested one (`requested: true`, sent by `checkForScan`). A revoked Google permission stops the script's trigger, so no message can come from it; Pending's "No run has reported for N days" line is the sign.
