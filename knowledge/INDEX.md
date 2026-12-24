# Knowledge index

One line per file, newest last: `- [Title](path) — one-line hook`

## Lessons
- [Never model owed money as a negative account balance](lessons/2026-11-10-no-negative-balances.md) — balances >= 0; owed money goes in debts
- [Compare database timestamps in SQL, never against a JS Date](lessons/2026-11-11-compare-timestamps-in-sql.md) — JS Date drops microseconds; compare columns in SQL
- [Tick a task's acceptance criteria when it's marked done](lessons/2026-11-13-tick-criteria-when-done.md) — Status: done also ticks the criteria in tasks.md and the plan
- [Seed cycle rows and their payments in separate transactions](lessons/2026-11-13-now-fixed-per-transaction.md) — now() is fixed per transaction; write timestamp-compared rows in separate withUser calls
- [Wrap usePathname() in a layout in Suspense under cacheComponents](lessons/2026-11-13-suspense-around-usepathname.md) — layout hooks reading request data need a Suspense boundary with a same-UI fallback
- [State the exact scope in an option's label when asking the owner to choose](lessons/2026-11-13-state-scope-in-option-labels.md) — put the list or count in the label; ask open scope as its own question
- [Check the database host before any DB command, and never run against production](lessons/2026-11-14-check-db-host.md) — read .env.local host; dev endpoint only
- [Show a headline figure on the owner's real data before planning how it's defined](lessons/2026-11-14-show-figure-on-real-data.md) — worked example with real numbers, approved before building
- [Read the deployment's regions field to see where functions run, not the region in the logs](lessons/2026-11-15-check-deployment-region.md) — get_deployment regions, not log region; state what evidence cannot show
- [Show a mock of the placement before building a new UI element](lessons/2026-11-16-mock-placement-first.md) — when the plan doesn't name a position, show 2–3 placements and get a pick first
- [Qualify the outer table in raw SQL subqueries](lessons/2026-11-17-qualify-outer-table.md) — Drizzle may render the column unqualified; spell out "table"."col"
- [Give DB-backed tests an explicit timeout](lessons/2026-11-17-db-test-timeout.md) — 30 s testTimeout in vitest.config.mts; run 3 times before calling it green
- [Remember that pushing to main migrates production through the Vercel build](lessons/2026-11-24-push-migrates-production.md) — read vercel.json before planning a deploy-order step; no manual production migration

## Decisions
- [Stack](decisions/2026-11-09-stack.md) — Next.js + Neon/Drizzle + Neon Auth on Vercel; RLS via restricted role and per-request transaction
- [RLS policy claims](decisions/2026-11-10-rls-policy-claims.md) — policies read request.jwt.claims directly; auth.user_id() isn't installed
- [Rename to Keep tabs on](decisions/2026-11-13-rename-keep-tabs-on.md) — app renamed from Kinsenas; repo and folder keep-tabs-on
- [Owner-only for now](decisions/2026-11-13-owner-only-for-now.md) — friends deferred, no date; multi-user code stays
- [Dev branch for local work](decisions/2026-11-14-dev-branch-for-local-work.md) — Neon dev branch for local work and tests; production only in Vercel
- [Migrate in the Vercel build](decisions/2026-11-14-migrate-in-vercel-build.md) — build runs db:migrate before next build; additive-only migrations
- [Architecture update](decisions/2026-11-14-stack-2.md) — budget limits as a log, settings table, dev branch; updates the 2026-11-09 stack record
- [Vercel and Neon share a region](decisions/2026-11-14-vercel-and-neon-same-region.md) — functions run in sin1 next to Neon; region ruled out as the cause of slow loads
- [Pin Vercel functions to sin1](decisions/2026-11-15-pin-functions-to-sin1.md) — supersedes the same-region decision; deployment regions was iad1, vercel.json now pins sin1
- [Edit and undo linked payments](decisions/2026-11-16-edit-and-undo-payments.md) — which payment fields change, due-date roll-back via one marker column, amount locks on bills
- [Account icons](decisions/2026-11-16-account-icons.md) — a nullable icon key per account from fixed logo and colour-tile lists, no uploads

## Best practices

## Tasks
- [T-02](tasks/T-02.md) — App shell and accounts: sidebar, theme, accounts CRUD, RLS test
- [T-03](tasks/T-03.md) — Categories and activity: categories in Settings, income/expense/transfer entries, balances from entries
- [T-04](tasks/T-04.md) — Recurring bills: bills CRUD, pay with roll-forward, pixel progress bar, overdue badge
- [T-05](tasks/T-05.md) — Debts: debts CRUD, pay toward total, detail page with history, shared flash hook
- [T-06](tasks/T-06.md) — Goals: goals CRUD, add money as a linked transfer, detail page with from/to history
- [T-07](tasks/T-07.md) — Budget: limits stored as month snapshots on change, this month vs limits, striped over-budget bars, history
- [T-08](tasks/T-08.md) — Overview: five stat cards incl. budget left, account tiles, mini tables, empty states everywhere
- [T-09](tasks/T-09.md) — First-run setup and settings: settings table, /setup page, currency, start over
- [T-10](tasks/T-10.md) — Ship and the done signal: PWA manifest and icons, production migrate and Vercel deploy, month of real use
- [T-11](tasks/T-11.md) — Debts owed to you: debt direction, Receive as linked income, net worth stays the account sum
- [T-12](tasks/T-12.md) — Account history and Activity filters: per-account history with running balance, date filters, columns by type
- [T-13](tasks/T-13.md) — Exclude accounts from net worth: per-account include switch, net worth counts included accounts only
- [T-14](tasks/T-14.md) — Installments, outside transfers and notes: fixed-term purchases, transfers to a name, optional notes on five forms
- [T-15](tasks/T-15.md) — Activity polish, dates in words and editing entries: month picker, logged time, Remove wording, icons, edit plain entries
- [T-16](tasks/T-16.md) — Mobile layout, cards and a drawer: tables become cards below 768px, sidebar becomes a top bar with a drawer
- [T-17](tasks/T-17.md) — Bill and installment detail pages: payment history with date filter, linked from the list rows
- [T-18](tasks/T-18.md) — Edit or undo linked payments: edit from the history rows, due-date roll-back on remove, one additive marker column
- [T-19](tasks/T-19.md) — Overview redesign and account icons: four stat cards, five lists, pills, logo or colour tile per account, one additive column
- [T-20](tasks/T-20.md) — Set aside by linked transfers: a transfer can link to a bill, debt, installment or goal; separate Set aside figure next to Paid
- [T-21](tasks/T-21.md) — Set aside before tracking: an optional starting amount on bills, debts, installments and goals that counts in the Set aside bar
- [T-22](tasks/T-22.md) — Set aside summary page: one flat table of everything set aside, biggest first, Total of Set aside only
- [T-23](tasks/T-23.md) — Goals are a jar and installment payments pick their account: Add money removed, one goal figure from For transfers, From account chosen when paying (planned)
- [T-24](tasks/T-24.md) — Mark goals done: done_at column, Mark done and Reopen, done goals drop out of Set aside and Overview (planned)
- [T-25](tasks/T-25.md) — Phone bottom bar and Activity opens on today: tab bar plus More sheet replace the burger drawer, picker loses Month to date and Custom range (planned)
- [T-26](tasks/T-26.md) — Phone polish: full-screen Add entry sheet with account and category pickers, tinted account cards with a ⋯ menu

## Retros
- [T-01 to T-11](retros/2026-11-14-t01-t11.md) — whole-project retro: what shipped, lessons, recurring follow-ups, flaky RLS tests
- [T-12 to T-17](retros/2026-11-16-t12-t17.md) — scope grew in T-17, show-before-build pattern, month of use started 14 Nov
- [T-18 to T-24](retros/2026-11-18-t18-t24.md) — docs lagging code, production migrations unconfirmed, Set aside added to the brief
- [T-25 to T-58](retros/2026-12-23-t25-t58.md) — planning without reading repo facts (3 times), phone width never checked, stale statuses fixed, added T-59 and T-60
- [T-27](tasks/T-27.md) — Insights: where the money goes this month, by category, with a 6-month trend and a written summary (numbers only, no AI)
- [T-28](tasks/T-28.md) — Phone cards part 1: category icons, hero block, icon cards on Overview and Activity, Add entry hero
- [Drop the floating Insights button](decisions/2026-12-03-drop-floating-insights.md) — reverses the T-27 follow-up: the + is the only floating button, Insights stays in More and the sidebar
- [T-30](tasks/T-30.md) — UX-laws polish in six phases: finished screens after Add entry and payments, "Saving…" labels, page-shaped loading, grouped sidebar and Activity search, a review of the remaining pages, and the rule in CLAUDE.md
- [T-31](tasks/T-31.md) — Table and page fixes from the UX-laws review: what's left on rows, folded budget history, setup finish and sign-in feedback, 44px back links, Currency Saved state, clearer numbers on account, Budget and Insights
- [T-32](tasks/T-32.md) — Transfer "For" picker: searchable grouped sheet with plain names on phone and desktop, "For" as its own field on a phone transfer, and one Details column (payee over category) on the Activity table
- [T-33](tasks/T-33.md) — "What" field instead of Payee: worded for what people type, under Category on phone and desktop, no More row
- [T-34](tasks/T-34.md) — Activity totals and pages on the web: a Today / This month / All time grid per type, day subtotal rows, 25 entries per page
- [T-35](tasks/T-35.md) — Account cards split by net worth on phone and desktop, and a transfer From "Someone else" that saves as income
- [T-36](tasks/T-36.md) — Grouped expense: one entry with many items (new items table), shown as one row that opens to its items
- [Check the schema before drawing the mock](lessons/2026-12-05-check-schema-before-mock.md) — "like To" was not symmetric: From has a required account, so the mock had to carry a decision
- [One read-only look at production](decisions/2026-12-05-owner-allowed-one-production-read.md) — owner-approved exception to the no-production rule, for a spending analysis; the pasted app_user password is in the transcript
- [T-37](tasks/T-37.md) — Wrapped: a daily and monthly tabloid edition, computed on read from existing entries (no schema), November works with no backfill
- [T-38](tasks/T-38.md) — A photo on an entry: optional, one per entry, private Vercel Blob storage, thumbnail in Activity; the memory-lane gallery proposed separately
- [T-39](tasks/T-39.md) — An entry page at /activity/[id] with a photo card, details, Edit and Remove; the camera dot replaces the row thumbnail
- [T-40](tasks/T-40.md) — DROPPED. Memories: a gallery of entries with photos, grouped by month, thumbnails only, tiles open the entry page
- [T-41](tasks/T-41.md) — A List | Photos toggle on Activity: a grid of entries with photos grouped by month, same filters and pager, replaces the dropped Memories page
- [T-42](tasks/T-42.md) — Spent counts what leaves net worth: expenses from net-worth accounts plus transfers and set-asides out of net worth; payments from outside accounts are recorded but not counted again
- [T-43](tasks/T-43.md) — Received from someone is not income: a `received` flag on income entries (set by "Someone else…" as the source, editable), skipped by income totals and counted apart as Received
- [T-44](tasks/T-44.md) — Set aside ignores paid and finished items: paid-off debts, completed installments and done goals drop out; a partly paid debt shows set-aside minus payments
- [T-45](tasks/T-45.md) — Set aside by account, and Free to use: each item's money grouped by the account it sits in, per-account Balance, Set aside and Free to use, a before-tracking account on the item forms
- [T-46](tasks/T-46.md) — Net worth check: the month's change in net worth should equal income + received − spent; a pure check and one line on Overview when it is off
- [T-47](tasks/T-47.md) — Paste a message into a pending entry: a Pending page and a `pending_imports` table, a `mistral/mistral-5-nano` extractor (AI SDK 7 + Zod via AI Gateway) that reads amount, direction, date and reference, and an `ai_usage` log; a pending row changes no figure
- [T-49](tasks/T-49.md) — Account sender: an optional sender email on accounts; the Gmail OAuth work is removed because the owner's own Apps Script will push mail to the app (T-50), so the app holds no Google token
- [T-47 fixtures](tasks/T-47-fixtures.md) — 15 redacted real bank, GCash and Shopee emails (13 payments, 2 non-payments) with expected amount, direction and reference, copied into the extractor tests
- [T-48](tasks/T-48.md) — Confirm, skip and look-alikes: Confirm opens the entry form prefilled and saves through `saveEntry`, Skip, "Already saved." on a repeated reference, a "Looks like …" flag against existing entries, the source shown in Activity; no migration; also validates T-47
- [T-57](tasks/T-57.md) — Pending summary: the extractor also returns a short title and detail, saved on `pending_imports`; `/pending` shows them instead of the raw email (with "Show email"), and Confirm prefills Note from them; two nullable columns, mock in `prototypes/pending-summary.html`
- [T-58](tasks/T-58.md) — Scan now: a button on /pending leaves a request on `settings`; a 15-minute trigger in the owner's Google script claims it through a secret-protected route and runs the scan; mock in `prototypes/scan-now.html`
- [T-50](tasks/T-50.md) — Gmail through the owner's Apps Script: a protected `/api/ingest` endpoint, an `ingest_runs` log, a nightly script in the owner's Google account that posts each bank email, a backfill in batches, and a Gmail line on /pending; new criteria replace the Schedule and OAuth ones
- [T-53](tasks/T-53.md) — Telegram bot, nightly buttons, undo and alerts: pending cards with category buttons that save through the app's own save (moved to `lib/entries.ts`), Undo, `/scan`, and a notify route the Google script calls nightly for pending rows, scan failures and the net worth check
- [T-52](tasks/T-52.md) — Telegram bot, reach and menu: a webhook route that answers only the owner's Telegram id, dedupes update ids, and replies to three menu buttons (Accounts, Pending, This week) from the database
- [Give the owner one exact step at a time](lessons/2026-12-23-steps-for-the-owner.md) — where, what to type, what they should see; no extra commands or options
- [T-54](tasks/T-54.md) — Telegram bot, type to log, edit and ask: the model only proposes a draft card, Confirm writes through writeEntry; new bot_drafts table, daily call limit
- [T-55](tasks/T-55.md) — Telegram bot, cost and analysis: `/cost` priced from one constant, and a free-Mistral answer to "why am I overspending" from a capped SQL summary with a number check
- [T-56](tasks/T-56.md) — Telegram bot, pay and manage: pay bills, debts and installments, add money to goals, set budget limits and manage accounts by typing, through cores moved out of the server actions, with a confirm card and Undo
- [Check which models the owner can pay for before choosing one](lessons/2026-12-23-check-what-the-owner-can-pay-for.md) — read earlier plans for the free-credit limit; a criterion naming a paid model gets the free one, stated in the plan
