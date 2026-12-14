import { update } from "./state.js";
import { activeAutoDebitWindow, mandateAutoSubmitEnabled, processMandateScheduledDebits } from "./mandateService.js";

let running = false;
let started = false;
let lastRun = 0;

function queuePreDebitNotice(state, event, message) {
  if (!state.settings?.sms?.events?.[event]) return;
  if (!Array.isArray(state.notices)) state.notices = [];
  state.notices.unshift({
    id: `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    at: new Date().toISOString(),
    event,
    text: `${message} (SMS/Email queued)`,
  });
  state.notices = state.notices.slice(0, 40);
}

export function enqueueMandateAutoDebits() {
  if (!mandateAutoSubmitEnabled()) return;
  if (running) return;
  if (!activeAutoDebitWindow()) return;
  const now = Date.now();
  if (now - lastRun < 45_000) return;
  running = true;
  lastRun = now;
  update(async (state) => {
    await processMandateScheduledDebits(state, (draft, event, message) => queuePreDebitNotice(draft, event, message));
    return true;
  }).catch(() => {}).finally(() => {
    running = false;
  });
}

export function startMandateAutoDebitLoop() {
  if (started || !mandateAutoSubmitEnabled()) return;
  started = true;
  setTimeout(enqueueMandateAutoDebits, 15_000);
  setInterval(enqueueMandateAutoDebits, 60_000);
}
