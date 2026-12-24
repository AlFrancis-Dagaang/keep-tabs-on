import { sql } from "drizzle-orm";
import { type AnyPgColumn, bigint, boolean, check, date, index, integer, jsonb, pgPolicy, pgTable, smallint, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";

// The user withUser() put in the transaction's claims. Every table's policy compares user_id to this.
export const currentUserId = sql`(current_setting('request.jwt.claims', true)::json->>'sub')::uuid`;

const ownRows = (userId: AnyPgColumn) =>
  pgPolicy("own rows", { for: "all", using: sql`${userId} = ${currentUserId}`, withCheck: sql`${userId} = ${currentUserId}` });

export const settings = pgTable(
  "settings",
  {
    userId: uuid("user_id").primaryKey(),
    currency: text().notNull().default("PHP"), // an ISO code from lib/money.ts's currencies
    setupDone: boolean("setup_done").notNull().default(false),
    scanRequestedAt: timestamp("scan_requested_at", { withTimezone: true }), // set by Scan now, cleared when the Gmail script claims it
  },
  (t) => [
    check("settings_currency", sql`${t.currency} in ('PHP', 'USD')`),
    ownRows(t.userId),
  ],
).enableRLS();

export const accounts = pgTable(
  "accounts",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    name: text().notNull(),
    startingBalance: bigint("starting_balance", { mode: "number" }).notNull().default(0), // centavos
    includeInNetWorth: boolean("include_in_net_worth").notNull().default(true),
    icon: text(), // a key from lib/account-icons.ts, or null for the generic icon
    sender: text(), // the email address this account's bank mails come from, or null
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [ownRows(t.userId)],
).enableRLS();

export const categories = pgTable(
  "categories",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    name: text().notNull(),
    kind: text({ enum: ["spending", "income"] }).notNull(),
    icon: text(), // a key from lib/category-icons.ts, or null for the generic icon
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique().on(t.userId, t.kind, t.name),
    check("categories_kind", sql`${t.kind} in ('spending', 'income')`),
    ownRows(t.userId),
  ],
).enableRLS();

export const bills = pgTable(
  "bills",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    name: text().notNull(),
    amount: bigint({ mode: "number" }).notNull(), // centavos
    nextDueDate: date("next_due_date", { mode: "string" }).notNull(),
    dueDay: smallint("due_day").notNull(), // the day of the month the owner picked; monthly rolls land on it, clamped
    repeat: text({ enum: ["weekly", "biweekly", "monthly", "quarterly", "yearly"] }).notNull(),
    cycleStart: timestamp("cycle_start", { withTimezone: true }).notNull().defaultNow(), // payments after this count toward this cycle
    setAsideBefore: bigint("set_aside_before", { mode: "number" }).notNull().default(0), // centavos set aside before tracking; counts until the cycle rolls past set_aside_before_at
    setAsideBeforeAt: timestamp("set_aside_before_at", { withTimezone: true }).notNull().defaultNow(), // when that amount was last changed
    setAsideBeforeAccountId: uuid("set_aside_before_account_id").references(() => accounts.id, { onDelete: "set null" }), // the account that amount sits in; null shows as "Not assigned"
    note: text(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("bills_amount", sql`${t.amount} > 0`),
    check("bills_set_aside_before", sql`${t.setAsideBefore} >= 0`),
    check("bills_due_day", sql`${t.dueDay} between 1 and 31`),
    check("bills_repeat", sql`${t.repeat} in ('weekly', 'biweekly', 'monthly', 'quarterly', 'yearly')`),
    ownRows(t.userId),
  ],
).enableRLS();

export const installments = pgTable(
  "installments",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    name: text().notNull(),
    monthlyAmount: bigint("monthly_amount", { mode: "number" }).notNull(), // centavos
    months: smallint().notNull(),
    paidBefore: smallint("paid_before").notNull().default(0), // months paid before tracking started
    dueDay: smallint("due_day").notNull(), // like bills: monthly rolls land on it, clamped
    nextDueDate: date("next_due_date", { mode: "string" }).notNull(),
    accountId: uuid("account_id").references(() => accounts.id, { onDelete: "restrict" }), // unused: each payment picks its From account
    setAsideBefore: bigint("set_aside_before", { mode: "number" }).notNull().default(0), // centavos set aside before tracking; counts until a payment after set_aside_before_at
    setAsideBeforeAt: timestamp("set_aside_before_at", { withTimezone: true }).notNull().defaultNow(), // when that amount was last changed
    setAsideBeforeAccountId: uuid("set_aside_before_account_id").references(() => accounts.id, { onDelete: "set null" }), // the account that amount sits in; null shows as "Not assigned"
    note: text(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("installments_monthly_amount", sql`${t.monthlyAmount} > 0`),
    check("installments_set_aside_before", sql`${t.setAsideBefore} >= 0`),
    check("installments_months", sql`${t.months} between 1 and 120`),
    check("installments_paid_before", sql`${t.paidBefore} between 0 and ${t.months} - 1`),
    check("installments_due_day", sql`${t.dueDay} between 1 and 31`),
    ownRows(t.userId),
  ],
).enableRLS();

export const debts = pgTable(
  "debts",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    name: text().notNull(),
    direction: text({ enum: ["owe", "owed"] }).notNull().default("owe"), // owe: you pay it; owed: someone pays you
    total: bigint({ mode: "number" }).notNull(), // centavos
    deadline: date({ mode: "string" }).notNull(),
    paidBefore: bigint("paid_before", { mode: "number" }).notNull().default(0), // centavos paid (or received) before tracking started
    setAsideBefore: bigint("set_aside_before", { mode: "number" }).notNull().default(0), // centavos set aside before tracking started
    setAsideBeforeAccountId: uuid("set_aside_before_account_id").references(() => accounts.id, { onDelete: "set null" }), // the account that amount sits in; null shows as "Not assigned"
    note: text(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("debts_set_aside_before", sql`${t.setAsideBefore} >= 0`),
    check("debts_direction", sql`${t.direction} in ('owe', 'owed')`),
    check("debts_total", sql`${t.total} > 0`),
    check("debts_paid_before", sql`${t.paidBefore} between 0 and ${t.total}`),
    ownRows(t.userId),
  ],
).enableRLS();

export const goals = pgTable(
  "goals",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    name: text().notNull(),
    target: bigint({ mode: "number" }).notNull(), // centavos
    deadline: date({ mode: "string" }).notNull(),
    accountId: uuid("account_id").references(() => accounts.id, { onDelete: "restrict" }), // unused: a goal is a jar, not an account
    savedBefore: bigint("saved_before", { mode: "number" }).notNull().default(0), // unused: folded into set_aside_before
    setAsideBefore: bigint("set_aside_before", { mode: "number" }).notNull().default(0), // centavos set aside before tracking started
    setAsideBeforeAccountId: uuid("set_aside_before_account_id").references(() => accounts.id, { onDelete: "set null" }), // the account that amount sits in; null shows as "Not assigned"
    note: text(),
    doneAt: timestamp("done_at", { withTimezone: true }), // set by Mark done, cleared by Reopen; only hides the goal from Set aside and Overview
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("goals_set_aside_before", sql`${t.setAsideBefore} >= 0`),
    check("goals_target", sql`${t.target} > 0`),
    check("goals_saved_before", sql`${t.savedBefore} between 0 and ${t.target}`),
    ownRows(t.userId),
  ],
).enableRLS();

// A limit is written for the month it's set in and holds until a later row changes it, so past months keep theirs.
export const budgetMonths = pgTable(
  "budget_months",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    categoryId: uuid("category_id").notNull().references(() => categories.id, { onDelete: "cascade" }),
    month: date({ mode: "string" }).notNull(), // first of the month
    budget: bigint({ mode: "number" }), // centavos; null = limit removed
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique().on(t.userId, t.categoryId, t.month),
    check("budget_months_month", sql`extract(day from ${t.month}) = 1`),
    check("budget_months_budget", sql`${t.budget} > 0`),
    ownRows(t.userId),
  ],
).enableRLS();

// FKs are checked without RLS, so actions must confirm account and category ids are the user's own.
export const transactions = pgTable(
  "transactions",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    type: text({ enum: ["income", "expense", "transfer"] }).notNull(),
    amount: bigint({ mode: "number" }).notNull(), // centavos
    date: date({ mode: "string" }).notNull(),
    accountId: uuid("account_id").notNull().references(() => accounts.id, { onDelete: "restrict" }),
    toAccountId: uuid("to_account_id").references(() => accounts.id, { onDelete: "restrict" }), // transfers only
    categoryId: uuid("category_id").references(() => categories.id, { onDelete: "set null" }),
    toName: text("to_name"), // transfers only: someone outside the accounts, instead of toAccountId
    payee: text(),
    received: boolean().notNull().default(false), // income only: money from someone else, not earnings; income totals skip it
    note: text(),
    billId: uuid("bill_id").references(() => bills.id, { onDelete: "set null" }), // bill payments: expenses with no category
    debtId: uuid("debt_id").references(() => debts.id, { onDelete: "set null" }), // debt payments: expenses with no category
    goalId: uuid("goal_id").references(() => goals.id, { onDelete: "set null" }), // unused: old Add money transfers became set_aside_goal_id
    installmentId: uuid("installment_id").references(() => installments.id, { onDelete: "set null" }), // installment payments: expenses with no category
    // Transfers only: money set aside for an item. Separate from the four columns above, which mean "this entry is a payment".
    setAsideBillId: uuid("set_aside_bill_id").references(() => bills.id, { onDelete: "set null" }),
    setAsideDebtId: uuid("set_aside_debt_id").references(() => debts.id, { onDelete: "set null" }),
    setAsideGoalId: uuid("set_aside_goal_id").references(() => goals.id, { onDelete: "set null" }),
    setAsideInstallmentId: uuid("set_aside_installment_id").references(() => installments.id, { onDelete: "set null" }),
    paidTo: text("paid_to"), // bill, debt and installment payments: who was paid, free text
    rolledCycleStart: timestamp("rolled_cycle_start", { withTimezone: true }), // the bill payment that closed a cycle: the cycle_start it replaced, so a remove can reopen it
    photo: text(), // pathname of the full photo in the private Blob store; the thumbnail is the same path with "-thumb" before the extension
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("transactions_type", sql`${t.type} in ('income', 'expense', 'transfer')`),
    check(
      "transactions_set_aside",
      sql`num_nonnulls(${t.setAsideBillId}, ${t.setAsideDebtId}, ${t.setAsideGoalId}, ${t.setAsideInstallmentId}) = 0
        or (${t.type} = 'transfer' and num_nonnulls(${t.setAsideBillId}, ${t.setAsideDebtId}, ${t.setAsideGoalId}, ${t.setAsideInstallmentId}) = 1)`,
    ),
    check("transactions_amount", sql`${t.amount} > 0`),
    check(
      "transactions_transfer",
      sql`(${t.type} = 'transfer') = ((${t.toAccountId} is not null and ${t.toAccountId} <> ${t.accountId}) or ${t.toName} is not null)
        and not (${t.toAccountId} is not null and ${t.toName} is not null)`,
    ),
    ownRows(t.userId),
  ],
).enableRLS();

export type Settings = typeof settings.$inferSelect;
export type Account = typeof accounts.$inferSelect;
export type Category = typeof categories.$inferSelect;
export type Transaction = typeof transactions.$inferSelect;
export type Bill = typeof bills.$inferSelect;
export type Installment = typeof installments.$inferSelect;
export type Debt = typeof debts.$inferSelect;
export type Goal = typeof goals.$inferSelect;
export type BudgetMonth = typeof budgetMonths.$inferSelect;

// What a grouped expense was made of. transactions.amount stays the sum, so balances and totals never read this table.
export const transactionItems = pgTable(
  "transaction_items",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    transactionId: uuid("transaction_id").notNull().references(() => transactions.id, { onDelete: "cascade" }),
    name: text().notNull(),
    amount: bigint({ mode: "number" }).notNull(), // centavos
    position: smallint().notNull(),
  },
  (t) => [
    index("transaction_items_transaction_id").on(t.transactionId),
    check("transaction_items_amount", sql`${t.amount} > 0`),
    ownRows(t.userId),
  ],
).enableRLS();

// A message waiting to become an entry. It is a note only: no balance, budget or report reads this table.
export const pendingImports = pgTable(
  "pending_imports",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    source: text({ enum: ["paste", "gmail"] }).notNull(),
    externalId: text("external_id"), // the Gmail id; null for a paste. Postgres allows many nulls, never the same id twice
    accountId: uuid("account_id").notNull().references(() => accounts.id, { onDelete: "cascade" }),
    amount: bigint({ mode: "number" }).notNull(), // centavos
    direction: text({ enum: ["in", "out"] }).notNull(),
    date: date({ mode: "string" }).notNull(),
    reference: text(),
    originalText: text("original_text").notNull(),
    summaryTitle: text("summary_title"), // from the model, plain text; null for rows made before T-57
    summaryDetail: text("summary_detail"),
    status: text({ enum: ["pending", "confirmed", "skipped"] }).notNull().default("pending"),
    entryId: uuid("entry_id").references(() => transactions.id, { onDelete: "set null" }), // the entry made on Confirm
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique().on(t.userId, t.externalId),
    index("pending_imports_user_status").on(t.userId, t.status, t.createdAt),
    check("pending_imports_amount", sql`${t.amount} > 0`),
    check("pending_imports_source", sql`${t.source} in ('paste', 'gmail')`),
    check("pending_imports_direction", sql`${t.direction} in ('in', 'out')`),
    check("pending_imports_status", sql`${t.status} in ('pending', 'confirmed', 'skipped')`),
    check("pending_imports_text", sql`length(${t.originalText}) <= 4000`),
    check("pending_imports_summary_title", sql`${t.summaryTitle} is null or length(${t.summaryTitle}) <= 60`),
    check("pending_imports_summary_detail", sql`${t.summaryDetail} is null or length(${t.summaryDetail}) <= 80`),
    ownRows(t.userId),
  ],
).enableRLS();

// One row per model call, so cost can be read back later. The gateway id finds the exact price.
export const aiUsage = pgTable(
  "ai_usage",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    model: text().notNull(),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    feature: text().notNull(), // "import-extract"
    generationId: text("generation_id"),
  },
  (t) => [ownRows(t.userId)],
).enableRLS();

export type PendingImport = typeof pendingImports.$inferSelect;

// One row per report the Gmail script posts at the end of a run. The Pending page reads the newest; nothing else depends on it.
export const ingestRuns = pgTable(
  "ingest_runs",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    at: timestamp({ withTimezone: true }).notNull().defaultNow(),
    kind: text({ enum: ["nightly", "backfill"] }).notNull(),
    newCount: integer("new_count").notNull().default(0),
    alreadyCount: integer("already_count").notNull().default(0),
    failedCount: integer("failed_count").notNull().default(0),
    readCount: integer("read_count").notNull().default(0), // emails read so far (a backfill batch reports the running count)
    total: integer(), // a backfill's emails to read; null for a nightly run
    error: text(), // why the run stopped early, or null
  },
  (t) => [
    index("ingest_runs_user_at").on(t.userId, t.at),
    check("ingest_runs_kind", sql`${t.kind} in ('nightly', 'backfill')`),
    ownRows(t.userId),
  ],
).enableRLS();

/** Telegram updates already answered, so a repeat delivery is ignored. Only the owner's updates are saved. */
export const telegramUpdates = pgTable(
  "telegram_updates",
  {
    updateId: bigint("update_id", { mode: "number" }).primaryKey(),
    userId: uuid("user_id").notNull(),
    at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [ownRows(t.userId)],
).enableRLS();

/** A card the typed bot path shows and waits on: nothing is written until Confirm. lib/bot-draft.ts checks the payload when it is read. */
export const botDrafts = pgTable(
  "bot_drafts",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    kind: text({ enum: ["log", "edit", "remove", "pending", "pay", "fund", "limit", "account-add", "account-edit", "account-remove"] }).notNull(),
    payload: jsonb().notNull(),
    status: text({ enum: ["open", "done", "cancelled"] }).notNull().default("open"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("bot_drafts_user_status").on(t.userId, t.status, t.createdAt),
    check("bot_drafts_kind", sql`${t.kind} in ('log', 'edit', 'remove', 'pending', 'pay', 'fund', 'limit', 'account-add', 'account-edit', 'account-remove')`),
    check("bot_drafts_status", sql`${t.status} in ('open', 'done', 'cancelled')`),
    ownRows(t.userId),
  ],
).enableRLS();

export type IngestRun = typeof ingestRuns.$inferSelect;
