import React from "react";
import { LegalLayout, LegalSection } from "./LegalLayout";

const sections: LegalSection[] = [
  {
    id: "about",
    title: "About these terms",
    body: (
      <>
        <p>These Terms of Use apply when you visit MoneyMinds or create an account. They are a contract between you and MoneyMinds. If you do not agree, please do not use the platform.</p>
        <p>Our Privacy Policy explains how we handle your personal information and forms part of these terms.</p>
      </>
    ),
  },
  {
    id: "role",
    title: "What MoneyMinds is, and is not",
    body: (
      <>
        <p>MoneyMinds is an online platform where startups, investors and financial advisors can meet and share information. We review applications and show members' profiles and track records.</p>
        <p><strong>MoneyMinds does not give investment, legal or tax advice, and does not buy, sell or arrange investments.</strong> Nothing on the platform is an offer or recommendation to buy or sell any security. Scores, signals and AI-generated summaries are information only. Any dealings between members are their own responsibility, and each advisor is responsible for holding any registration or licence the law requires for the services they offer.</p>
      </>
    ),
  },
  {
    id: "accounts",
    title: "Accounts and approval",
    body: (
      <ul>
        <li>You must be at least 18 and give information that is true and complete.</li>
        <li>Every new account is reviewed by our team before it can be used. We may approve, reject or ask for more information, and we may suspend or close an account that breaks these terms.</li>
        <li>We use AI tools to help with background checks, but a person makes the final decision.</li>
        <li>Keep your password private. You are responsible for activity on your account.</li>
      </ul>
    ),
  },
  {
    id: "conduct",
    title: "How you may use the platform",
    body: (
      <ul>
        <li>Do not post anything false, misleading, unlawful or that infringes someone else's rights.</li>
        <li>Do not misrepresent your qualifications, registration or track record.</li>
        <li>Do not copy member information, scrape the platform, or contact members in ways that are spam or harassment.</li>
        <li>Do not try to break, overload or gain unauthorised access to the platform.</li>
        <li>Advisors must disclose any personal interest in a security they discuss.</li>
      </ul>
    ),
  },
  {
    id: "payments",
    title: "Payments",
    body: (
      <p>Paid features are priced in Canadian dollars (CAD), with applicable GST, HST or QST added at checkout. Payments are processed by Stripe. Fees and any refund rules are shown before you pay.</p>
    ),
  },
  {
    id: "content",
    title: "Your content",
    body: (
      <p>You keep ownership of what you post. You give MoneyMinds permission to store and display it on the platform as needed to run the service. We may remove content that breaks these terms.</p>
    ),
  },
  {
    id: "risk",
    title: "Investment risk",
    body: (
      <p>Investing in startups and other securities is risky and you can lose all of your money. Past results shown on the platform do not predict future results. Do your own research and speak to a qualified professional before making a decision.</p>
    ),
  },
  {
    id: "liability",
    title: "Limits of our responsibility",
    body: (
      <p>We work to keep the platform accurate and available, but we provide it "as is" and cannot promise it will always be error-free or uninterrupted. To the extent the law allows, MoneyMinds is not responsible for losses that come from decisions you or other members make using information on the platform. Nothing in these terms limits rights that you have under Canadian consumer protection law that cannot be waived.</p>
    ),
  },
  {
    id: "law",
    title: "Governing law",
    body: (
      <p>These terms are governed by the laws of the Province of Ontario and the federal laws of Canada that apply there. Any dispute will be handled by the courts of Ontario, unless the law gives you the right to bring it elsewhere.</p>
    ),
  },
  {
    id: "contact",
    title: "Changes and contact",
    body: (
      <p>We may update these terms and will post the new version here with a new date. If you keep using the platform after a change, you accept it. Questions: <a className="text-cyan-700 dark:text-cyan-400 underline" href="mailto:legal@moneymindsdigital.site">legal@moneymindsdigital.site</a>.</p>
    ),
  },
];

export const TermsOfAdvisoryPage: React.FC = () => (
  <LegalLayout
    crumb="Terms of Use"
    title="Terms of Use"
    intro="The rules for using MoneyMinds, what the platform does and does not do, and how disputes are handled."
    updated="December 2026"
    contactLabel="Legal contact"
    contactEmail="legal@moneymindsdigital.site"
    sections={sections}
  />
);
