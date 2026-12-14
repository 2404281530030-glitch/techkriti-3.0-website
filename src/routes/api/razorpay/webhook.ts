import { createFileRoute } from "@tanstack/react-router";
import { handleGatewayWebhook } from "@/lib/gateway-webhook.server";
export const Route = createFileRoute("/api/razorpay/webhook")({
  server: { handlers: { POST: ({ request }) => handleGatewayWebhook(request) } },
});
