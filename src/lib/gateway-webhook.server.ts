import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { isConfirmedPayment, type GatewayOrder, type GatewayPayment } from "./payment-validation";

export function verifyGatewaySignature(raw: Uint8Array, signature: string | null, secret: string) {
  if (!signature || !/^[0-9a-f]{64}$/i.test(signature) || !secret) return false;
  const expected = createHmac("sha256", secret).update(raw).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}

const captured = z.object({
  payload: z.object({ payment: z.object({ entity: z.object({
    id: z.string().regex(/^pay_[A-Za-z0-9]{1,80}$/), order_id: z.string().regex(/^order_[A-Za-z0-9]{1,80}$/),
    amount: z.number().int().positive(), currency: z.literal("INR"), status: z.literal("captured"),
  }) }) }),
});

async function readRaw(request: Request) {
  const reader = request.body?.getReader();
  const buffers: Uint8Array[] = [];
  let length = 0;
  if (!reader) return new Uint8Array();
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      length += next.value.length;
      if (length > 1024 * 1024) { await reader.cancel(); throw new RangeError("Webhook too large"); }
      buffers.push(next.value);
    }
    return Buffer.concat(buffers, length);
  } finally { reader.releaseLock(); }
}

export async function handleGatewayWebhook(request: Request) {
  if (import.meta.env["VITE_TECHKRITI_REVIEW_ONLY"] === "true" ||
      process.env["TECHKRITI_REVIEW_ONLY"] === "true" ||
      (process.env["VERCEL_GIT_COMMIT_REF"] ?? "").startsWith("techkriti-review-")) {
    return new Response("Review environment", { status: 503 });
  }
  const secret = process.env["RAZORPAY_WEBHOOK_SECRET"];
  const keyId = process.env["RAZORPAY_KEY_ID"];
  const keySecret = process.env["RAZORPAY_KEY_SECRET"];
  if (!secret || !keyId || !keySecret) return new Response("Webhook not configured", { status: 503 });
  let raw: Uint8Array;
  try { raw = await readRaw(request); }
  catch { return new Response("Webhook cannot be read", { status: 413 }); }
  if (!verifyGatewaySignature(raw, request.headers.get("x-razorpay-signature"), secret))
    return new Response("Invalid signature", { status: 401 });
  let json: unknown;
  try { json = JSON.parse(new TextDecoder().decode(raw)); }
  catch { return new Response("Invalid JSON", { status: 400 }); }
  if (!json || typeof json !== "object" || !("event" in json)) return new Response("Missing event", { status: 400 });
  if (json.event !== "payment.captured") return new Response(null, { status: 204 });
  const parsed = captured.safeParse(json);
  const eventId = request.headers.get("x-razorpay-event-id");
  if (!parsed.success || !eventId || !/^[A-Za-z0-9_-]{1,120}$/.test(eventId))
    return new Response("Invalid capture event", { status: 400 });
  const payment: GatewayPayment = parsed.data.payload.payment.entity;
  try {
    const result = await fetch(`https://api.razorpay.com/v1/orders/${payment.order_id}`, {
      headers: { Authorization: "Basic " + Buffer.from(`${keyId}:${keySecret}`).toString("base64") },
      signal: AbortSignal.timeout(8000),
    });
    if (!result.ok) return new Response("Gateway verification unavailable", { status: 503 });
    const order = await result.json() as GatewayOrder;
    // Retry rather than accepting an event while order settlement is incomplete.
    if (!isConfirmedPayment(payment, order)) return new Response("Order confirmation pending", { status: 503 });
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.rpc("record_verified_gateway_payment", {
      event_id: eventId, order_id: order.id, payment_id: payment.id, amount_paise: payment.amount,
    });
    if (error || data === "unknown_order") return new Response("Payment recording pending", { status: 503 });
    if (data === "payment_conflict") return new Response("Payment conflict", { status: 409 });
    return new Response(null, { status: 204 });
  } catch { return new Response("Temporary verification failure", { status: 503 }); }
}
