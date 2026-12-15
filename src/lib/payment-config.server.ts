type PaymentEnvironment = Readonly<Record<string, string | undefined>>;

// Keeping the key mode check on the server prevents a misconfigured preview
// from creating or verifying real payments.
export function razorpayConfig(env: PaymentEnvironment, reviewOnly: boolean) {
  if (
    reviewOnly ||
    env["TECHKRITI_REVIEW_ONLY"] === "true" ||
    (env["VERCEL_GIT_COMMIT_REF"] ?? "").startsWith("techkriti-review-")
  ) return null;

  const mode = env["RAZORPAY_MODE"];
  const id = env["RAZORPAY_KEY_ID"];
  const secret = env["RAZORPAY_KEY_SECRET"];
  if ((mode !== "test" && mode !== "live") || !id || !secret) return null;
  if (!id.startsWith(`rzp_${mode}_`) || id.length <= `rzp_${mode}_`.length) return null;
  if (mode === "live" && (env["VERCEL_ENV"] !== "production" ||
      (env["VERCEL_TARGET_ENV"] && env["VERCEL_TARGET_ENV"] !== "production"))) return null;

  return { id, secret, mode, webhookSecret: env["RAZORPAY_WEBHOOK_SECRET"] };
}
