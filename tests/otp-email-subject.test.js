import { expect, it, vi } from "vitest";
const mail = vi.hoisted(() => ({ send: vi.fn(async () => {}) }));
vi.mock("@sendgrid/mail", () => ({ default: { setApiKey: vi.fn(), send: mail.send } }));
vi.mock("../server/config.js", () => ({ config: { sendgridApiKey: "fixture" }, isEmailConfigured: true }));
import { sendLoginOtpEmail } from "../server/email.js";

it("NEW-12: the sign-in code is in the message body only, never in the subject", async () => {
  await sendLoginOtpEmail("user@example.test", "Sam", "4821");
  expect(mail.send).toHaveBeenCalledTimes(1);
  const [message] = mail.send.mock.calls[0];
  expect(message.subject).toBe("Your MoneyMinds sign-in verification code");
  expect(message.subject).not.toContain("4821");
  expect(message.text).toContain("4821");
  expect(message.html).toContain("4821");
});
