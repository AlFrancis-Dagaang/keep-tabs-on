// Runs in the owner's Google account (script.google.com). Finds bank mail and posts each email's text to the app; the app reads it.
// Script Properties: APP_URL (https://your-app.vercel.app, no trailing slash) and INGEST_SECRET.
// Mail is read through the Gmail advanced service (appsscript.json), which has only the gmail.readonly scope: this project cannot send or delete mail.

const WAIT_MS = 13000; // the free model allows about 5 requests a minute; set to 0 for a paid model
const DAYS = 3;
const MAX_ERRORS_IN_A_ROW = 2;
const POLL_MINUTES = 15; // how often Scan now is looked for; Apps Script allows 1, 5, 10, 15 or 30

function call(path, method, payload) {
  const props = PropertiesService.getScriptProperties();
  return UrlFetchApp.fetch(props.getProperty("APP_URL") + path, {
    method,
    contentType: "application/json",
    headers: { Authorization: "Bearer " + props.getProperty("INGEST_SECRET") },
    payload: payload ? JSON.stringify(payload) : undefined,
    muteHttpExceptions: true,
  });
}

function header(message, name) {
  const found = message.payload.headers.find((h) => h.name.toLowerCase() === name);
  return found ? found.value : "";
}

// The first part of this type, however deep the multipart tree goes.
function bodyText(part, mimeType) {
  if (part.mimeType === mimeType && part.body && part.body.data) {
    return Utilities.newBlob(part.body.data).getDataAsString(); // Apps Script hands the body back already decoded, as bytes
  }
  for (const child of part.parts || []) {
    const text = bodyText(child, mimeType);
    if (text) return text;
  }
  return "";
}

// Bank mail is often HTML only: strip its tags when there is no plain part.
function plainBody(payload) {
  const plain = bodyText(payload, "text/plain");
  if (plain.trim()) return plain;
  return bodyText(payload, "text/html")
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

// Runs one scan of the last DAYS days. Skips when another run holds the lock; returns whether it ran.
function runScan(requested) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(0)) return false;
  try {
    scan(requested);
  } finally {
    lock.releaseLock();
  }
  return true;
}

// The daily trigger: scan, then have the app message the pending cards and any net worth warning. Its trigger passes an event, so it takes no argument.
function nightly() {
  if (runScan(false)) call("/api/ingest/notify", "post");
}

function scan(requested) {
  const run = { kind: "nightly", new: 0, already: 0, failed: 0, read: 0, requested };
  let error;
  try {
    const senders = JSON.parse(call("/api/ingest/senders", "get").getContentText()).senders;
    if (!senders || !senders.length) throw new Error("No senders listed on any account.");
    let errorsInARow = 0;
    const query = "from:(" + senders.join(" OR ") + ") newer_than:" + DAYS + "d";
    let pageToken;
    do {
      const page = Gmail.Users.Messages.list("me", { q: query, pageToken });
      for (const { id } of page.messages || []) {
        const message = Gmail.Users.Messages.get("me", id, { format: "full" });
        const response = call("/api/ingest", "post", {
          id,
          from: header(message, "from"),
          receivedAt: new Date(Number(message.internalDate)).toISOString(),
          text: plainBody(message.payload),
        });
        run.read++;
        let status = "error";
        try { status = JSON.parse(response.getContentText()).status; } catch (e) {}
        if (status === "saved") run.new++;
        else if (status === "already-saved" || status === "duplicate-reference") run.already++;
        else if (["not-a-payment", "no-account"].includes(status)) { /* nothing to save, not a failure */ }
        else run.failed++;
        if (status === "budget") throw new Error("AI budget reached; stopped.");
        errorsInARow = status === "error" ? errorsInARow + 1 : 0;
        if (errorsInARow >= MAX_ERRORS_IN_A_ROW) throw new Error("Two errors in a row; stopped.");
        if (!["already-saved", "no-account", "shared-sender"].includes(status)) Utilities.sleep(WAIT_MS); // those never reach the model
      }
      pageToken = page.nextPageToken;
    } while (pageToken);
  } catch (e) {
    error = String(e.message || e).slice(0, 500);
  }
  if (error) run.error = error;
  call("/api/ingest/runs", "post", run); // always report, so /pending shows a failed run too
}

function installNightlyTrigger() {
  for (const trigger of ScriptApp.getProjectTriggers()) {
    if (trigger.getHandlerFunction() === "nightly") ScriptApp.deleteTrigger(trigger);
  }
  ScriptApp.newTrigger("nightly").timeBased().everyDays(1).atHour(23).nearMinute(0).inTimezone("Asia/Manila").create();
}

// The 15-minute trigger: asks the app whether Scan now was pressed and scans if so. No press, no scan, no model call.
function checkForScan() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(0)) return; // a scan is running; the press is still waiting, not lost
  let requested = false;
  try {
    requested = JSON.parse(call("/api/ingest/scan-request", "post").getContentText()).requested === true;
  } catch (e) {}
  lock.releaseLock();
  if (requested) runScan(true);
}

function installScanPoller() {
  for (const trigger of ScriptApp.getProjectTriggers()) {
    if (trigger.getHandlerFunction() === "checkForScan") ScriptApp.deleteTrigger(trigger);
  }
  ScriptApp.newTrigger("checkForScan").timeBased().everyMinutes(POLL_MINUTES).create();
}
