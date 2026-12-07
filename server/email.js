import sgMail from "@sendgrid/mail";
import { config, isEmailConfigured } from "./config.js";

if (isEmailConfigured) {
  sgMail.setApiKey(config.sendgridApiKey);
}

const FROM_EMAIL = process.env.SENDGRID_FROM_EMAIL || "noreply@moneyminds.app";
const FROM_NAME = "MoneyMinds";

export const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);

async function sendEmail({ to, subject, text, html }) {
  if (!isEmailConfigured) {
    console.warn("Email was not sent: email provider is not configured.");
    return;
  }

  await sgMail.send({
    to,
    from: { email: FROM_EMAIL, name: FROM_NAME },
    subject,
    text,
    html: html || text,
  });
}

export async function sendPasswordResetEmail(email, resetUrl) {
  await sendEmail({
    to: email,
    subject: "Reset your MoneyMinds password",
    text: `You requested a password reset.\n\nClick the link below to set a new password (expires in 1 hour):\n${resetUrl}\n\nIf you did not request this, you can ignore this email.`,
    html: `
      <p>You requested a password reset.</p>
      <p><a href="${escapeHtml(resetUrl)}">Reset your password</a> (expires in 1 hour)</p>
      <p>If you did not request this, you can ignore this email.</p>
    `,
  });
}

export async function sendWelcomeEmail(email, fullName) {
  await sendEmail({
    to: email,
    subject: "Welcome to MoneyMinds — your profile is under review",
    text: `Hi ${fullName},\n\nThank you for applying to MoneyMinds! Your profile is currently under review by our admin team.\n\nYou will receive another email once your profile has been approved.\n\nThe MoneyMinds Team`,
    html: `
      <p>Hi ${escapeHtml(fullName)},</p>
      <p>Thank you for applying to MoneyMinds! Your profile is currently under review by our admin team.</p>
      <p>You will receive another email once your profile has been approved.</p>
      <p>The MoneyMinds Team</p>
    `,
  });
}

export async function sendApprovalEmail(email, fullName, approvedRoles) {
  await sendEmail({
    to: email,
    subject: "Your MoneyMinds profile has been approved!",
    text: `Hi ${fullName},\n\nGreat news — your MoneyMinds profile has been approved!\n\nYour approved roles: ${approvedRoles.join(", ")}\n\nYou can now sign in and start using the platform.\n\nThe MoneyMinds Team`,
    html: `
      <p>Hi ${escapeHtml(fullName)},</p>
      <p>Great news — your MoneyMinds profile has been approved!</p>
      <p><strong>Your approved roles:</strong> ${escapeHtml(approvedRoles.join(", "))}</p>
      <p>You can now sign in and start using the platform.</p>
      <p>The MoneyMinds Team</p>
    `,
  });
}

export async function sendRejectionEmail(email, fullName, reason) {
  await sendEmail({
    to: email,
    subject: "MoneyMinds — profile application update",
    text: `Hi ${fullName},\n\nUnfortunately your MoneyMinds profile application was not approved at this time.\n\n${reason ? `Reason: ${reason}\n\n` : ""}If you have questions, please contact our support team.\n\nThe MoneyMinds Team`,
    html: `
      <p>Hi ${escapeHtml(fullName)},</p>
      <p>Unfortunately your MoneyMinds profile application was not approved at this time.</p>
      ${reason ? `<p><strong>Reason:</strong> ${escapeHtml(reason)}</p>` : ""}
      <p>If you have questions, please contact our support team.</p>
      <p>The MoneyMinds Team</p>
    `,
  });
}

export async function sendLoginOtpEmail(email, fullName, code) {
  await sendEmail({
    to: email,
    subject: "Your MoneyMinds sign-in verification code",
    text: `Hi ${fullName},\n\nYour login verification code is:\n\n${code}\n\nThis code expires in 10 minutes. Do not share it with anyone.\n\nIf you did not request this, change your password immediately.\n\nThe MoneyMinds Team`,
    html: `
      <p>Hi ${escapeHtml(fullName)},</p>
      <p>Your login verification code is:</p>
      <h1 style="font-size:40px;letter-spacing:12px;font-family:monospace;color:#111;">${escapeHtml(code)}</h1>
      <p>This code expires in <strong>10 minutes</strong>. Do not share it with anyone.</p>
      <p>If you did not request this, please change your password immediately.</p>
      <p>The MoneyMinds Team</p>
    `,
  });
}

export async function sendPaymentReceiptEmail(email, fullName, amount, itemDescription) {
  await sendEmail({
    to: email,
    subject: "MoneyMinds — payment receipt",
    text: `Hi ${fullName},\n\nYour payment of $${amount.toFixed(2)} for "${itemDescription}" was successful.\n\nThank you!\n\nThe MoneyMinds Team`,
    html: `
      <p>Hi ${escapeHtml(fullName)},</p>
      <p>Your payment of <strong>$${amount.toFixed(2)}</strong> for <em>${escapeHtml(itemDescription)}</em> was successful.</p>
      <p>Thank you!</p>
      <p>The MoneyMinds Team</p>
    `,
  });
}
