# Gmail forwarder

A script in your own Google account finds the bank mail and posts each email's text to the app. The app holds no Google token.

## One-time setup
1. Production first: in Vercel (Production) set `INGEST_SECRET` (long and random, e.g. `openssl rand -hex 32`) and `INGEST_USER_ID` (your Neon Auth user id), then redeploy. Until both are set the routes answer 503.
2. Go to script.google.com, New project. Name it "Keep tabs on Gmail".
3. Project Settings, tick "Show appsscript.json manifest file in editor".
4. Paste `scripts/gmail-forwarder.gs` into `Code.gs`, and `scripts/appsscript.json` into `appsscript.json`.
5. Project Settings, Script Properties, add `APP_URL` (the app's address, no trailing slash) and `INGEST_SECRET` (the same value as Vercel).
6. In the editor pick `nightly` and press Run. Google asks to authorize: choose your account, then on "Google hasn't verified this app" click Advanced, then "Go to Keep tabs on Gmail (unsafe)" (it is your own script), and Allow.
7. Pick `installNightlyTrigger` and press Run once. The Triggers page now shows a daily run around 11 pm Manila time (Google gives no exact minute).

## Day to day
- To run now, press Run on `nightly` in the editor. It reads the last 3 days; emails already saved are skipped, so running twice is safe.
- Open `/pending`: the Gmail line shows the last run, how many were new, and what failed. Each payment email waits there to be confirmed or skipped.
- An email from a sender no account lists is ignored. Set the Sender on the account first. If two accounts list the same sender, its emails are counted as failed.

## Scope
This version uses the built-in `GmailApp`, which needs the full-mailbox scope; the script only reads. Part B of T-50 tries the read-only Gmail advanced service and says here which one stays.
