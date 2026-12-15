import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, FileText, Mail } from "lucide-react";
import { Header } from "@/app/components/Header";
import { InstitutionalFooter } from "@/app/components/footer/InstitutionalFooter";

export type LegalSection = { id: string; title: string; body: React.ReactNode };

type Props = {
  crumb: string;
  title: string;
  intro: string;
  updated: string;
  contactLabel: string;
  contactEmail: string;
  sections: LegalSection[];
};

export const LegalLayout: React.FC<Props> = ({ crumb, title, intro, updated, contactLabel, contactEmail, sections }) => {
  const [active, setActive] = useState(sections[0]?.id ?? "");

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const scrollTo = (id: string) => {
    setActive(id);
    const el = document.getElementById(id);
    if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.pageYOffset - 90, behavior: "smooth" });
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#070d18] text-slate-900 dark:text-slate-100 transition-colors">
      <Header />
      <main className="pt-6 sm:pt-8 pb-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-6">
          <Link to="/" className="hover:text-cyan-600 flex items-center gap-1 transition-colors">
            <ArrowLeft className="w-3.5 h-3.5" /> Home
          </Link>
          <span>/</span>
          <span className="text-cyan-700 dark:text-cyan-400 font-semibold">{crumb}</span>
        </div>

        <div className="relative overflow-hidden rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1329] p-8 sm:p-12 mb-10 shadow-xl shadow-cyan-950/5">
          <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-cyan-500 via-teal-400 to-blue-600" />
          <div className="max-w-3xl">
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight mb-4">{title}</h1>
            <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed">{intro}</p>
            <p className="mt-6 pt-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              Last updated: <span className="font-semibold text-slate-800 dark:text-slate-200">{updated}</span>
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-4 lg:sticky lg:top-24 space-y-4">
            <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1527] shadow-sm">
              <div className="flex items-center gap-2 text-xs font-bold uppercase text-slate-500 mb-4 tracking-wider">
                <FileText className="w-3.5 h-3.5 text-cyan-600" /> Contents
              </div>
              <nav className="space-y-1">
                {sections.map((s, i) => (
                  <button
                    key={s.id}
                    onClick={() => scrollTo(s.id)}
                    className={`w-full text-left px-3 py-2 text-xs font-medium transition-all ${
                      active === s.id
                        ? "bg-cyan-500/10 text-cyan-700 dark:text-cyan-400 font-semibold border-l-2 border-cyan-500"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/50"
                    }`}
                  >
                    {i + 1}. {s.title}
                  </button>
                ))}
              </nav>
            </div>
            <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1527] shadow-sm">
              <div className="flex items-center gap-2 text-xs font-bold uppercase text-slate-500 mb-2 tracking-wider">
                <Mail className="w-3.5 h-3.5 text-cyan-600" /> {contactLabel}
              </div>
              <a href={`mailto:${contactEmail}`} className="text-sm font-semibold text-cyan-700 dark:text-cyan-400 hover:underline">
                {contactEmail}
              </a>
            </div>
          </div>

          <div className="lg:col-span-8 space-y-6">
            {sections.map((s, i) => (
              <section key={s.id} id={s.id} className="p-6 sm:p-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1527] shadow-sm">
                <h2 className="text-xl sm:text-2xl font-bold mb-4 flex items-center gap-2">
                  <span className="text-cyan-600 text-base">{String(i + 1).padStart(2, "0")}.</span> {s.title}
                </h2>
                <div className="text-slate-600 dark:text-slate-300 text-sm leading-relaxed space-y-3 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1">
                  {s.body}
                </div>
              </section>
            ))}
          </div>
        </div>
      </main>
      <InstitutionalFooter />
    </div>
  );
};
