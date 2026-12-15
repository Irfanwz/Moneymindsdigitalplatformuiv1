import React from "react";
import { LegalLayout, LegalSection } from "./LegalLayout";

const sections: LegalSection[] = [
  {
    id: "approach",
    title: "Our approach to security",
    body: <p>We take the security of member information seriously. This page describes the protections we use and how to tell us about a security problem.</p>,
  },
  {
    id: "controls",
    title: "What we do",
    body: (
      <ul>
        <li>All traffic uses encrypted HTTPS connections.</li>
        <li>Passwords are stored as one-way hashes, never as plain text.</li>
        <li>Sessions use secure, HTTP-only cookies.</li>
        <li>Administrator access is role-based, and administrator actions are written to an audit log.</li>
        <li>New accounts are reviewed by our team before they can be used.</li>
        <li>Sign-in attempts are rate limited to slow down guessing attacks.</li>
      </ul>
    ),
  },
  {
    id: "report",
    title: "Report a vulnerability",
    body: (
      <>
        <p>If you think you have found a security problem, please email <a className="text-cyan-700 dark:text-cyan-400 underline" href="mailto:security@moneymindsdigital.site">security@moneymindsdigital.site</a> with the steps to reproduce it. We will acknowledge your report and keep you updated.</p>
        <p>Please do not access or change other people's data, disrupt the service, or share the problem publicly until we have had a reasonable time to fix it. If you follow these rules and act in good faith, we will not take legal action against you.</p>
      </>
    ),
  },
  {
    id: "incidents",
    title: "If something goes wrong",
    body: <p>If a security incident affects your personal information in a way that creates a real risk of significant harm, we will notify you and the Office of the Privacy Commissioner of Canada as the law requires.</p>,
  },
  {
    id: "you",
    title: "How you can help",
    body: (
      <ul>
        <li>Use a strong password that you do not use anywhere else.</li>
        <li>Never share your password or sign-in links.</li>
        <li>Tell us right away if you think someone else has used your account.</li>
      </ul>
    ),
  },
];

export const SecurityDisclosuresPage: React.FC = () => (
  <LegalLayout
    crumb="Security"
    title="Security"
    intro="How MoneyMinds protects your information, and how to report a security problem."
    updated="December 2026"
    contactLabel="Security contact"
    contactEmail="security@moneymindsdigital.site"
    sections={sections}
  />
);
