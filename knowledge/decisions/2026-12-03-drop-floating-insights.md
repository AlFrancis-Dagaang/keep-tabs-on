# Drop the floating Insights button on phones

## Context
The T-27 follow-up added a round Insights button above the floating + on every phone page (`prototypes/mobile-fab.html`). A UX-laws review (T-30) found the clay hero, the clay + and the dark Insights circle compete for attention (Von Restorff), and the + is the one action people repeat.

## Options
- **A (chosen):** remove the button. Insights stays in the More sheet and the sidebar. The + is the only floating button.
- B: keep it. Rejected: Insights is a rare visit (once a month), and a second always-visible circle dilutes the + .
- C: keep it on Overview only. Rejected: a button that comes and goes is one more thing to learn for a rare page.

## Decision
Option A. This reverses the owner's own T-27 follow-up request; the owner confirmed it when approving the T-30 plan.

## Consequences
- `components/floating-insights.tsx` is deleted and `app/(app)/layout.tsx` no longer renders it.
- `knowledge/tasks/T-27.md` and `prototypes/mobile-fab.html` still describe it, as history.
