import { defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "./vite.config";

export default mergeConfig(viteConfig, defineConfig({
  test: {
    // Existing route fixtures sign in with passwords. OTP integration tests
    // explicitly enable the separate email challenge. Production is unchanged.
    env: { EMAIL_OTP_ENABLED: "false" },
    // The GPT-OSS tokenizer takes ~6s to load on a cold start.
    testTimeout: 30000,
    // Fixture setup (password hashing, store start-up) can exceed the 10s default on a busy or slow CI runner.
    hookTimeout: 30000,
  },
}));
