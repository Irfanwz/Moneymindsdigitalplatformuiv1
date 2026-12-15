import { useEffect } from "react";
import { useLocation } from "react-router-dom";

const SITE = "MoneyMinds";
const PAGES: Record<string, { title: string; description: string; index?: boolean }> = {
  "/": { title: "MoneyMinds — Verified Advisory & Dealflow Platform", description: "MoneyMinds connects startups, investors and advisors, with profile verification, advisory groups and training." },
  "/advisors": { title: `Find Financial Advisors | ${SITE}`, description: "Browse verified financial advisors by specialization, industry and location." },
  "/apply": { title: `Apply to Join | ${SITE}`, description: "Apply as a startup, investor or financial advisor. Every application is reviewed before access is granted." },
  "/privacy-policy": { title: `Privacy Policy | ${SITE}`, description: "How MoneyMinds collects, uses and protects personal information." },
  "/terms-of-advisory": { title: `Terms of Use | ${SITE}`, description: "The terms that apply to using the MoneyMinds platform." },
  "/security-disclosures": { title: `Security | ${SITE}`, description: "How to report a security issue to MoneyMinds." },
  "/login": { title: `Sign in | ${SITE}`, description: "Sign in to your MoneyMinds account.", index: false },
  "/forgot-password": { title: `Reset your password | ${SITE}`, description: "Request a link to reset your MoneyMinds password.", index: false },
  "/reset-password": { title: `Choose a new password | ${SITE}`, description: "Choose a new password for your MoneyMinds account.", index: false },
};
PAGES["/privacy"] = PAGES["/privacy-policy"];
PAGES["/terms"] = PAGES["/terms-of-advisory"];
PAGES["/security"] = PAGES["/security-disclosures"];

function setMeta(name: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.name = name;
    document.head.appendChild(el);
  }
  el.content = content;
}

// Gives each public page its own title and description. Blog pages set their own.
export function RouteMeta() {
  const { pathname } = useLocation();
  useEffect(() => {
    if (pathname.startsWith("/blogs")) {
      // Blog pages set their own title; make sure an earlier private page's "noindex" does not stick.
      setMeta("robots", "index,follow");
      return;
    }
    const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
    const page = PAGES[path];
    if (page) {
      document.title = page.title;
      setMeta("description", page.description);
      setMeta("robots", page.index === false ? "noindex,nofollow" : "index,follow");
    } else {
      // Signed-in screens and anything unlisted: a generic title, never indexed.
      document.title = SITE;
      setMeta("robots", "noindex,nofollow");
    }
  }, [pathname]);
  return null;
}
