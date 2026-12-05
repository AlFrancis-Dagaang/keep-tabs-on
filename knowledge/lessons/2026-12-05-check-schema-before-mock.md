# Check a requested field against the schema constraints before drawing the mock
Date: 2026-12-05   Task: T-35

## What happened
The owner asked for a transfer's From to be "someone else", like To. I drew the mock first and only then found that `transactions.accountId` is required and `saveEntry` needs an income category, so a transfer cannot have no source. The mock had to carry a decision (save it as an income, or add a column) the owner had not been shown.

## Root cause
I treated "like To" as symmetric. To has an optional `toName` column; From has none and a not-null FK.

## Rule
Before drawing a mock for a field that mirrors an existing one, read the column and its constraints in `db/schema.ts` and the action's validation. If they are not symmetric, put the cost of each way in the first message with the mock.

## Applies when
A request says "also like X", "same as X" or "can be open ended" for a form field or column.
