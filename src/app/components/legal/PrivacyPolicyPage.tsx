import React from "react";
import { LegalLayout, LegalSection } from "./LegalLayout";

const sections: LegalSection[] = [
  {
    id: "who",
    title: "Who we are",
    body: (
      <>
        <p>MoneyMinds is an online platform that connects startups, investors and financial advisors in Canada. This policy explains what personal information we collect, why we collect it, and the choices you have. It is written to follow Canada's Personal Information Protection and Electronic Documents Act (PIPEDA) and applicable provincial privacy laws.</p>
        <p>By creating an account you agree to this policy.</p>
      </>
    ),
  },
  {
    id: "collect",
    title: "What we collect",
    body: (
      <ul>
        <li><strong>Account details:</strong> name, email, phone number, city, country and a password (stored only as a one-way hash).</li>
        <li><strong>Profile details:</strong> the information you give for the roles you request (startup, investor or financial advisor), such as your biography, experience, certifications, investment interests and company information.</li>
        <li><strong>Documents:</strong> files you upload to support your application, such as credentials or identity-related evidence.</li>
        <li><strong>Payment information:</strong> payments are handled by Stripe. We do not store full card numbers.</li>
        <li><strong>Usage and security data:</strong> sign-in events, your consent to these documents, and actions recorded in our audit log.</li>
        <li><strong>Cookies:</strong> we use essential cookies to keep you signed in and to remember your theme choice. We do not use them for advertising.</li>
      </ul>
    ),
  },
  {
    id: "use",
    title: "How we use it",
    body: (
      <ul>
        <li>To review and approve applications and keep the platform safe for its members.</li>
        <li>To run your account, show your profile to other members according to your privacy settings, and provide the features you use.</li>
        <li>To process payments, prevent fraud and meet legal obligations.</li>
        <li>To send service messages such as approval decisions and password resets.</li>
      </ul>
    ),
  },
  {
    id: "ai",
    title: "Automated checks and AI",
    body: (
      <>
        <p>To help our team review applications, we use AI tools and public web sources to gather and summarise information about applicants. These results are a starting point only. A person at MoneyMinds makes every approval or rejection decision.</p>
        <p>Information sent to AI service providers is limited to what is needed for the check. If you disagree with a decision, contact us and we will have it reviewed.</p>
      </>
    ),
  },
  {
    id: "share",
    title: "Who we share it with",
    body: (
      <>
        <p>We do not sell your personal information. We share it only with:</p>
        <ul>
          <li>Service providers who help us run the platform, such as hosting, database, email, payment (Stripe) and AI and search providers. They may only use it to provide their service to us.</li>
          <li>Other members, to the extent your profile settings allow.</li>
          <li>Authorities, when the law requires it.</li>
        </ul>
        <p>Some of these providers store or process information outside Canada, including in the United States. Your information may be subject to the laws of those places while it is there.</p>
      </>
    ),
  },
  {
    id: "safeguards",
    title: "How we protect it",
    body: (
      <p>We use encrypted connections (HTTPS), hashed passwords, access controls for staff, and an audit log of administrator actions. No system is completely secure, so please use a strong, unique password and tell us right away if you think your account was accessed by someone else.</p>
    ),
  },
  {
    id: "rights",
    title: "Your rights",
    body: (
      <>
        <p>You may ask us to:</p>
        <ul>
          <li>give you access to the personal information we hold about you;</li>
          <li>correct information that is wrong or out of date;</li>
          <li>delete your account and personal information, or withdraw your consent, subject to what we must keep by law (for example payment and audit records).</li>
        </ul>
        <p>You can download a copy of your data (export) and request account deletion yourself, at any time, from <a href="/account/privacy" className="underline">Account → Privacy &amp; data</a> after signing in.</p>
        <p>You can also email us from the address on your account. We aim to reply within 30 days. If you are not satisfied, you can contact the Office of the Privacy Commissioner of Canada.</p>
      </>
    ),
  },
  {
    id: "retention",
    title: "How long we keep it",
    body: (
      <p>We keep your information while your account is active and for as long as needed for the purposes above. After you ask us to close your account, we delete or anonymise your personal information, except records we are required to keep for legal, tax, fraud-prevention or audit reasons.</p>
    ),
  },
  {
    id: "changes",
    title: "Changes to this policy",
    body: <p>If we make important changes, we will post the new version here with a new date and, where appropriate, tell you by email.</p>,
  },
  {
    id: "contact",
    title: "Contact us",
    body: <p>For privacy questions or requests, email <a className="text-cyan-700 dark:text-cyan-400 underline" href="mailto:privacy@moneymindsdigital.site">privacy@moneymindsdigital.site</a>.</p>,
  },
];

export const PrivacyPolicyPage: React.FC = () => (
  <LegalLayout
    crumb="Privacy Policy"
    title="Privacy Policy"
    intro="What personal information MoneyMinds collects, how we use and protect it, and how you can access or delete it."
    updated="December 2026"
    contactLabel="Privacy contact"
    contactEmail="privacy@moneymindsdigital.site"
    sections={sections}
  />
);
