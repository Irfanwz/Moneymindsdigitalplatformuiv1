import { defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "./vite.config";

export default mergeConfig(viteConfig, defineConfig({
  test: {
    // Existing route fixtures sign in with passwords. OTP integration tests
    // explicitly enable the separate email challenge. Production is unchanged.
    // Agent runs normally retry a failed AI call after minutes; fixtures that test a failure want it
    // at once. tests/agent-retry.test.js covers the retries.
    env: { EMAIL_OTP_ENABLED: "false", AGENT_RETRY_DELAYS_MS: "" },
    // The GPT-OSS tokenizer takes ~6s to load on a cold start.
    testTimeout: 30000,
    // Fixture setup (password hashing, store start-up) can exceed the 10s default on a busy or slow CI runner.
    hookTimeout: 30000,
  },
}));
