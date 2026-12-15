import { test } from "node:test";
import assert from "node:assert/strict";
import { razorpayConfig } from "./payment-config.server.ts";

const testEnv = { RAZORPAY_MODE: "test", RAZORPAY_KEY_ID: "rzp_test_fixture", RAZORPAY_KEY_SECRET: "fixture" };
const liveEnv = { ...testEnv, RAZORPAY_MODE: "live", RAZORPAY_KEY_ID: "rzp_live_fixture" };

test("test credentials work, but not on a read-only review", () => {
  assert.equal(razorpayConfig({ ...testEnv, VERCEL_ENV: "preview" }, false)?.mode, "test");
  assert.equal(razorpayConfig(testEnv, true), null);
  assert.equal(razorpayConfig({ ...testEnv, TECHKRITI_REVIEW_ONLY: "true" }, false), null);
  assert.equal(razorpayConfig({ ...testEnv, VERCEL_GIT_COMMIT_REF: "techkriti-review-fixture" }, false), null);
});

test("reject mismatched modes and missing credentials", () => {
  assert.equal(razorpayConfig({ ...testEnv, RAZORPAY_KEY_ID: "rzp_live_fixture" }, false), null);
  assert.equal(razorpayConfig({ ...testEnv, RAZORPAY_KEY_SECRET: "" }, false), null);
  assert.equal(razorpayConfig({ ...testEnv, RAZORPAY_MODE: "" }, false), null);
});

test("live keys work only in the intended Vercel production target", () => {
  assert.equal(razorpayConfig(liveEnv, false), null);
  assert.equal(razorpayConfig({ ...liveEnv, VERCEL_ENV: "preview" }, false), null);
  assert.equal(razorpayConfig({ ...liveEnv, VERCEL_ENV: "production", VERCEL_TARGET_ENV: "staging" }, false), null);
  assert.equal(razorpayConfig({ ...liveEnv, VERCEL_ENV: "production", VERCEL_TARGET_ENV: "production" }, false)?.mode, "live");
});
