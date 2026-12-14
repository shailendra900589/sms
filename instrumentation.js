export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startMandateAutoDebitLoop } = await import("./lib/mandateScheduler.js");
  startMandateAutoDebitLoop();
}
