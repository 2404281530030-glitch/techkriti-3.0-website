import { createHmac } from "node:crypto";
import { expect, test } from "bun:test";
import { verifyGatewaySignature } from "./gateway-webhook.server";
test("Razorpay webhook uses exact raw body and rejects malformed or modified signatures", () => {
  const secret = "test-only-unit-secret";
  const raw = new TextEncoder().encode('{"event": "payment.captured"}');
  const signature = createHmac("sha256", secret).update(raw).digest("hex");
  expect(verifyGatewaySignature(raw, signature, secret)).toBe(true);
  expect(verifyGatewaySignature(raw, "00", secret)).toBe(false);
  expect(verifyGatewaySignature(raw, signature, "")).toBe(false);
  expect(verifyGatewaySignature(new TextEncoder().encode('{"event":"payment.captured"}'), signature, secret)).toBe(false);
});
