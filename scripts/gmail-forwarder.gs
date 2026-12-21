// Runs in the owner's Google account (script.google.com). Finds bank mail and posts each email's text to the app; the app reads it.
// Script Properties: APP_URL (https://your-app.vercel.app, no trailing slash) and INGEST_SECRET.

const WAIT_MS = 13000; // the free model allows about 5 requests a minute; set to 0 for a paid model
const DAYS = 3;
const MAX_ERRORS_IN_A_ROW = 2;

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

function nightly() {
  const run = { kind: "nightly", new: 0, already: 0, failed: 0, read: 0 };
  let error;
  try {
    const senders = JSON.parse(call("/api/ingest/senders", "get").getContentText()).senders;
    if (!senders || !senders.length) throw new Error("No senders listed on any account.");
    let errorsInARow = 0;
    // A thread's messages all come back, so older ones in a new thread are posted too; the app skips ones already saved.
    for (const thread of GmailApp.search("from:(" + senders.join(" OR ") + ") newer_than:" + DAYS + "d")) {
      for (const message of thread.getMessages()) {
        const response = call("/api/ingest", "post", {
          id: message.getId(),
          from: message.getFrom(),
          receivedAt: message.getDate().toISOString(),
          text: message.getPlainBody(),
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
    }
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
