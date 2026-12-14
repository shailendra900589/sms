import { applySetuWebhookPayload, verifySetuWebhookSignature } from "../../../../lib/setuWebhook.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY = 120_000;

export async function POST(req) {
  try {
    const raw = await req.text();
    if (raw.length > MAX_BODY) {
      return Response.json({ ok: false, message: "Payload too large" }, { status: 413 });
    }
    const signature = req.headers.get("x-setu-signature") || req.headers.get("X-Setu-Signature");
    if (!verifySetuWebhookSignature(raw, signature)) {
      return Response.json({ ok: false, message: "Invalid signature" }, { status: 401 });
    }
    let payload;
    try {
      payload = raw ? JSON.parse(raw) : {};
    } catch {
      return Response.json({ ok: false, message: "Invalid JSON" }, { status: 400 });
    }
    const result = await applySetuWebhookPayload(payload);
    return Response.json({ ok: true, ...result }, { status: 200 });
  } catch (error) {
    console.error("setu-webhook", error);
    return Response.json({ ok: false, message: "Webhook handler failed" }, { status: 500 });
  }
}

export async function GET() {
  return Response.json({ ok: true, service: "setu-mandate-webhook" }, { status: 200 });
}