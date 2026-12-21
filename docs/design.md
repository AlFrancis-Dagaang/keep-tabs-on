# Design

## Feel
Calm, warm and readable, like the Claude app. Notion-style layout: left sidebar navigation, page title with a short serif description, clean data tables. One playful element: the pixel progress bars.

## Layout
- Sidebar: Overview, Accounts, Activity and Recurring bills, then a collapsible "Plan ahead" row (Installments, Goals, Debts, Budget, Set aside; it opens by itself on those pages), Insights, Settings, light/dark toggle. The phone tab bar and More sheet list every page as before.
- Set aside page: one table (Kind, Item, Set aside, Out of, Status) grouped by the account the money sits in (a transfer's To account), accounts in their usual order and "Not assigned" last; each group has a header, its items biggest first and a Subtotal row, and an item split across accounts shows in each with that account's amount. Items with nothing set aside are left out; the Total row sums Set aside only and equals the sum of the subtotals. Status is a clay pill ("Ready to pay"; "Full" for goals and for debts owed to you) once Set aside reaches Out of, else "₱X to go". Cards below md. Done goals, paid-off debts and completed installments are left out; a partly paid debt shows its set-aside minus the payments made, never below 0 (taken off the account each payment came from first, then the biggest part). An amount set aside before tracking sits in the account picked under it on the bill, debt, installment or goal form ("Account holding it", shown once the amount is above 0), else "Not assigned". `/accounts` cards and an account page add Set aside and Free to use (balance − set aside in that account) when the account holds set-aside money; balances themselves are never split.
- Mobile (below 768px): the sidebar becomes a bottom tab bar: Overview, Accounts, Activity, Bills and More, icon over label, the current page's tab lit (Bills on `/bills/[id]` too). More opens a bottom sheet with Installments, Goals, Debts, Budget, Set aside and Settings; it closes when a page is chosen. There is no top bar. Sign out and the theme toggle sit on the Settings page below 768px.
- Mobile tables: each row is a card (title, labelled fields, amount top right, actions); Overview mini-tables are compact lists. From 768px up they are tables.
- Between 768px and their width, wide tables scroll sideways inside their panel; the page never scrolls sideways.
- Edit and pay forms open in a centered modal.
- Add entry and Edit entry, below 768px, are a full-screen sheet instead (`prototypes/mobile-add-entry.html`): Expense, Income and Transfer tabs, a large amount that takes focus on an Add, Account and Category as big buttons that open a bottom sheet of rows (accounts show their balance, the chosen row is ticked), Transfer with From and To side by side ("Someone else…" in To keeps a transfer; in From, on a new entry only, it switches the form to Income: the To account becomes Account and the name goes in "From"), a full-width date row and note, no "More" row: the optional "What" field (the payee column; "From" on income) sits under Category, and a transfer shows "For" under From and To instead and a Save button pinned at the bottom. A new entry starts on the account used last (kept in the browser's localStorage). From 768px up it is the modal with selects. The "For" choice on a transfer is the same kind of sheet on both: grouped under Bills, Debts, Installments and Goals with plain names, "None" first, and a search field once a list passes 8 rows (the sheet is capped to a narrow column from 768px up).
- Accounts (`prototypes/mobile-accounts.html`, `prototypes/activity-totals-accounts.html`): a Net worth card, then a grid of cards tinted with their tile colour in two sections, "In net worth · N" and "Not in net worth · N" (each with its sum; the second is muted; an empty section is hidden). One column below 768px, three from there up. Each card has the icon, the name (opens the account), a big balance and a ⋯ with Edit and Remove.

## Colors
Token | Light | Dark
---|---|---
Background | #FAF9F5 | #1F1F1E
Surface | #FFFFFF | #262624
Raised | #F0EEE6 | #30302E
Border | #E3E1D8 | #3A3A37
Text | #1F1E1C | #ECEAE3
Muted text | #6E6B63 | #A3A19A
Accent (clay) | #C96442, white text | #C96442, white text

Clay is used only for primary buttons, "Done / Ready / Under budget" badges, completed progress bars and overdue warnings. A negative figure (over budget) is shown in the red destructive text colour, not clay.
Theme follows the system light/dark setting, with a manual toggle.

## Type
- Source Serif 4 (weight 500): page titles, section headings, big numbers, page descriptions.
- Instrument Sans (400–600): tables, buttons, labels, forms.
- Tabular numbers everywhere for money.

## Shapes
- Panels and stat cards: 1px border, 12px radius, no heavy shadows.
- Buttons: 8px radius. Primary = clay fill. Secondary = raised gray, like a neutral "Open" button.
- Filters and badges: pills. Status pills: Due soon, Upcoming, Today, Paid.

## Progress bars (signature element)
- 12 square pixel blocks, 11px each, 3px gaps, no rounding.
- Filled blocks: black in light mode, off-white in dark mode. Empty blocks: border color.
- Blocks drop in one by one when shown.
- Completed bars turn clay. Over-budget bars use clay diagonal stripes.
- When a bill cycle, debt or goal completes, the bar flashes briefly, like clearing a line.
- Respect reduced-motion settings.
- Loading: `LoadingBar` shows the shape of the page (phone: a hero block and card rows; desktop: header, cards and rows) as soft grey blocks that pulse (static under reduced motion). The 12 blocks are only the progress bar and the finished-screen flourish.
- App icon: 5 blocks in a row, 3 white and 2 darker orange, on clay.
- Sign-in: a centered card with the icon, the serif name, the tagline and a clay Google button. Sign out sits at the bottom of the sidebar.
- Sign-in pending: the Google button locks and says "Redirecting…" while it works (a failure re-enables it with one line); it is 48px tall.
- Setup finish: after Finish the form turns into the clay hero with a check, "You're set up", the starting total and "N accounts · PHP", and one Done that goes to Overview. A failed Finish shows "Fix N things above to finish" beside the button and scrolls to the first error; on a phone Finish is pinned at the bottom and Remove is 44px.
- Detail pages open with a 44px "← List" link (`components/back-link.tsx`). Settings' Currency Save says "Saving…" and then "Saved" until the choice changes again; the goal page's Mark done is a secondary button and its empty state links to Activity.
- The account form has an optional Sender email field under Name (the address the bank mails come from).
- Balances as cards: the account page shows its balance as a card above the history, desktop Accounts shows net worth as a card above the account cards (phones already have theirs), Budget's three totals shrink on phones, and Insights writes out the chosen month's Income and Spent under the chart.

## Dates, icons and wording
- Dates are shown in words, "Jan 2, 2027" (`formatDate`); form date inputs stay native. Rows dated today carry a small "Today" tag. Activity and account history show the logged time as a muted second line.
- Icons are lucide, 16px, before the text (never instead of it), decorative. Sidebar pages and Add, Edit, Remove and Record payment buttons have one.
- Removing something says "Remove", never "Delete".
- Progress lines say what is left: "· ₱8,000.00 left to pay" (debts: "left to receive" when owed to you; "Paid off" or "Collected" when done), "· 11 left" payments on installments, "· ₱5,000.00 left this cycle" on a bill ("Complete this cycle" when paid). A Goals or Debts row states its target once, in the "of" line.
- Budget History keeps the latest past month open and folds older months behind "Earlier months (N)".
- Activity totals (desktop): a Today / This month / All time grid for Expense, Income and Transfer sits above the filters and ignores them; the table starts each day with a tinted row (entry count, Spent, Income, Moved over the whole day); Activity shows 25 entries per page on phone and desktop, with a Prev / numbers / Next footer, and any filter change returns to page 1.
- Grouped expense: on an expense, "Split into items" shows rows of a name and an amount (2 to 30) and the amount becomes their sum, read-only; "Don't split" turns it back. Activity shows it as one row with an "N items" line that opens to the names and amounts (a `<details>`, phone and desktop). Totals, subtotals, budget and Insights count it once, at the sum. Search also matches item names.
- Activity search: a field at the top of the filter bar (full width on phones) that matches payee, note and category name, submitted with Enter; it keeps the type and date filters, and a clear ✕ shows while searching. An empty result says what was searched.
- Activity table (desktop): the All, Expense and Income views share one "Details" column: the payee (the source, on income) is the name with the category muted under it, and with no payee the category is the name, as on the phone cards. Account and Note follow; Transfer keeps From, To, For and Note.
- A submit button says "Saving…" while pending and stays locked; its own label returns after.
- Finished screen (`components/finished-screen.tsx`): after Add entry saves, the form turns into a clay hero with a check, "Added −₱250.00" ("Moved" for a transfer), account and date, the new balance of each account touched and the 12 blocks filling once. It stays until Done (the one strong button); Add another opens a clean form, View in Activity opens that day, and the back gesture acts as Done. A phone shows it full screen, desktop inside the dialog. Edit still closes straight away.
- Payment finished screen (`PaidScreen`, same component): after Record payment on a bill, debt or installment it shows what was paid, what is left with the real progress blocks and, when it finishes the bill cycle, debt or installment, a green "Paid in full" / "Paid off" / "Collected in full" card with all 12 blocks. Done closes; the link opens the bill, debt or installment page. Finished installments and debts keep a disabled Record payment button so this screen isn't unmounted by the refresh.
- Accounts show an icon before the name in lists: a bank logo from a fixed list (BPI, GCash, Maya, UnionBank, GSave, MariBank, files in `public/banks/`), or a colour tile (fixed palette, the first letter of the name), or a generic lucide icon (wallet, landmark, smartphone, banknote) when none is picked. One nullable `icon` text on accounts; no uploads.
- Month picker: a button with the selected month ("November 2026") opens a year header with arrows, a 4×3 month grid, "This month" and "All dates". Months before the earliest entry or after the current one are dimmed; the current month is underlined. Activity opens on today (the button reads "Today") and its picker also has a "Today" row; "All dates" there is `?all=1`. Other pages open on all dates. Old `from`/`to` links still filter.

## Insights page
A month with previous and next arrows (never past this month), then Income, Spent and Left. A written line below is a template filled with those numbers (no AI). Where it went: spent money by group, biggest first, as bars with amount, share and the change against the month before; expenses group by category, payments with no category as Bills, Debts and Installments, a set-aside by its For item (Bills, Debts, Installments or Goals), and any other transfer out as "Transfers out". Last 6 months: income and spent bars side by side, the chosen month in bold. Colours are the existing tokens (clay for spent, foreground for income); no chart library. Spent follows "What counts as spent" below. Desktop puts the two panels side by side; phones stack them. It is a sidebar page and sits in the phone More sheet; there is no floating Insights button (the + is the only floating button on phones).

## Overview page
Reference mock: the owner's image (T-19). Four stat cards: Net worth ("Across N accounts"), Income this month and Expenses this month (each with an arrow and % against last month, hidden when last month has no data), Bills due in 7 days (₱ total). Only Expenses has a pixel bar: this month's spending as a share of income (full and clay when over, hidden when income is 0). The cards are equal height. Below: Accounts (icon, name, balance), Upcoming bills (date, amount, "Due soon" within 3 days or "Upcoming" pill), Goals (open ones only: name, pixel bar, %), Debts (name, amount, pixel bar) and Recent activity (date with "Today" tag, description, amount), each with a "View all" link. Budget left no longer shows here; it lives on Budget.
- Desktop: four cards in a row, then a grid whose panels stretch to fill their row, so no column ends short: Accounts, Upcoming bills, Goals; then Debts and the wider Recent activity.
- Mobile: cards and lists stack in the same order; lists are compact, no labels.

## Copy
- Plain, sentence case, active verbs: "Record payment", "Add entry", "Create goal".
- Empty states tell the user what to do next.
- Errors say what to fix.

### What counts as spent
Spent is money leaving the net-worth accounts, decided per entry by `spentAmount` in `lib/money.ts`. Overview, Insights and Wrapped all use it.

| Entry | Counts as spent |
|---|---|
| Income | no |
| Expense from a net-worth account | yes |
| Expense from an account outside net worth | no (it counted when the account was funded; it still shows in Activity, lowers the balance and marks a bill, debt or installment paid) |
| Transfer to someone else | yes |
| Transfer, a set-aside included, to an account outside net worth | yes, in the month it was made |
| Transfer between two net-worth accounts | no |
| Transfer from an account outside net worth | no |

Budget figures and the Activity totals grid are unchanged: they count expenses only.

### What counts as income
Income is earnings. An income entry marked "Received from someone" (a friend paying you back) is recorded and raises the balance as before, but `monthTotals`, Overview, Insights and Wrapped skip it. On the Add entry form, choosing "Someone else…" as the source of a transfer switches it to an income and ticks the "Received from someone (not income)" checkbox, which sits under the From field on any income form, so Edit can tick or clear it on old entries. A transfer from an account outside net worth into a net-worth account is never income either. Activity marks a received entry with "Received" before its details (the name is the From field), the day line shows Received apart from Income, and the desktop totals grid has a Received row: marked income plus those transfers (the Transfer row still counts every transfer). The hero's Income chip leaves received money out.

### Net worth check
Overview checks the month against itself: the change in net worth (balances at the month's end minus the month before's, counting entries by date) should equal income + received − spent, using the definitions above (`netWorthCheck` in `lib/money.ts`). When they agree nothing shows. When they do not, one line under the top of the page reads "Net worth is off by ₱X this month", in the error colour. Income and received money that land in an account outside net worth do not change net worth, so they are left out of what is expected. Editing an account's balance cannot trigger it: the starting balance sits at both ends of the month and cancels.

## Wrapped page
A loud, newspaper-style front page for one day or one month, computed when it opens (nothing is saved, so an edited payment updates its old edition). Daily | Monthly are plain text tabs above the masthead (underlined when active, 44px tall); the previous/next arrows sit on the dateline either side of the date and its "Today so far" / "Closed edition" label, and the next arrow stops at today or this month and the previous one at the first entry. Day: headline, deck, In / Out / Entries strip, biggest single expense, where it went by category, bills/debts/installments paid, a neutral one-line quote. Month: headline, Income / Spent / Left, spending by day, top 3 categories (the full list stays on Insights, which links here), daily average, no-spend days, most repeated "What", the biggest day and single expense, and a budget verdict. Figures use the Insights definitions (a grouped expense counts once; spent follows "What counts as spent"; the day edition's bills-paid list still shows a payment made from an account outside net worth); the wording is a template filled with them, no AI. Newsprint paper turns dark in dark mode; red marks only the EXTRA tag and the biggest bar, and today shows a "Today so far" badge instead of "Closed edition". Printing gives black on white with no controls, so the browser's Save as PDF works. It is a sidebar row under Insights and sits in the phone More sheet.

## Photos on entries
Every entry (income, expense, transfer) and the Pay bill, Pay debt, Pay installment and Edit payment dialogs have an optional "Photo", one per entry, right under Note: a dashed tile that opens the camera or gallery on a phone, a file picker on desktop. After picking, a 72px preview shows with Replace and Remove (44px each). The picture is shrunk on the device before upload (long side 1600px, JPEG) and a 320px thumbnail is made beside it, which also drops location data. Activity marks an entry with a photo by a small clay camera dot on its icon (phone) or a camera icon after its name (desktop); payment histories keep a 36px thumbnail. Opening any photo, there or on the entry page, shows it on black with the entry's label and a 44px X on a bar above (Esc or a tap on the black closes it too): edge to edge on a phone, a fixed 720px-wide panel (never wider than 90% of the window, picture fitted, not cropped) on desktop. Photos live in a private Blob store and are served only through a signed-in route that checks the entry is yours. If an upload fails the entry is still saved and says "Saved, but the photo didn't upload."; replacing, removing or deleting the entry deletes the files.

## Entry page
Tapping an entry in Activity (the whole phone card, or the name in the desktop table) opens `/activity/[id]`: a back link to Activity, the amount big in the serif font with a pill for its type and one for its category, the date, then the photo card, the details and Edit / Remove. The photo card shows the photo at 4:3 (tap for full screen) with Replace and Remove photo as 44px buttons on it (Remove photo asks "Remove this photo?" first, like Remove on an entry); with no photo it is a dashed "Add a photo" tile. Adding, replacing or removing saves at once, without opening Edit. Details are a labelled list (Account, or From and To for a transfer, Category, What, Paid to, Note); a grouped expense lists its items under it, and a bill, debt or installment payment shows a "Paid" row linking to its page and has no Edit here (its Edit stays on that page). Remove keeps its warning and returns to Activity. Desktop puts the photo card left, the details right and Edit / Remove at the top right; phones stack them. A missing or someone else's entry is a 404.

## Activity: List | Photos
A "View: List" dropdown (the same outlined control as Type and Dates, with a list or picture icon, 44px on a phone) toggles Activity between List, as it has always been, and Photos: a grid of only the entries that have a photo, newest first, grouped under month headings ("December 2026"). On a phone it is the last control, on its own row; on desktop it sits at the right end of the filter row. The type filter, search and month picker apply to both and keep the view, and switching view keeps them. Photos opens on all dates (List opens on today). The grid is 2 columns on a phone with a caption over each picture (what, amount, day) and 4 columns on desktop, 36 a page with the same pager. Tiles show only the small thumbnail, loaded as they scroll into view, and open that entry's page. With nothing to show it says there are no photos here and suggests All types or a wider range.

## Pending page
`/pending`, right after Activity in the sidebar (and in More on a phone). The Gmail status line has an outlined "Scan now" button at its right (44px on a phone): pressing it leaves a request for the Google script, which checks every 15 minutes; the button then reads "Requested…" and is disabled, with "Scan requested. The script picks it up within 15 minutes; reload to see the result." under the line. Below it, a "Paste a message" form: an account select, a textarea and a full-width "Add to pending" button that reads "Reading…" while the model works. Below it, the pending rows, newest first: date, account, amount signed like Activity (+ in, − out) and a Summary: the model's short title in bold, its detail (channel and kind) and the reference in a muted line, and a "Show email" / "Hide email" button that opens the original text in place (a row with no summary shows the first 120 characters of the text instead); on a phone each row is a card with the date and amount as its title. A message that is not a payment, or has no readable amount and direction, says so under the form and keeps the text. A message with no printed date uses today and says "No date found, used today." once. A pending row changes no balance, budget or report until it is confirmed. Each row ends in two buttons: Confirm (filled) opens the Add entry form prefilled with the account, type, amount, date and a Note (`title · detail · ref N`, editable), and I pick the category and What; Skip (plain) drops the row. A row with the same account, amount and direction as an entry within a day shows "Looks like …" above "Same, skip" and "Import anyway", which replace Confirm and Skip. A message whose reference is already in that account says "Already saved." Activity shows "From email" or "From a pasted message" under an entry made from a pending row, and nothing under a manual one.
A "Gmail" line sits under the page header, from the newest script run: "Last run: Dec 21, 11:04 pm · 3 new, 9 already saved", what failed, and "No run has reported for N days" after 2 days; during a backfill it shows progress ("120 of 400 read"). No button: the script runs on its own timer. Until `INGEST_SECRET` and `INGEST_USER_ID` are set it also shows my user id in small text, for the setup.

