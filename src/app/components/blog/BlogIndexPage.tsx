import React, { useEffect } from "react";
import { Link } from "react-router-dom";
import { Clock, Calendar, ArrowRight } from "lucide-react";
import { BLOG_ARTICLES } from "./blogData";
import { Header } from "@/app/components/Header";
import { InstitutionalFooter } from "@/app/components/footer/InstitutionalFooter";

// /blogs lists every article; /blogs/:id opens one.
export const BlogIndexPage: React.FC = () => {
  useEffect(() => {
    document.title = "Blog | MoneyMinds";
  }, []);

  return (
    <div className="min-h-screen bg-[#fafafa] dark:bg-[#070b14] text-slate-900 dark:text-slate-100">
      <Header />
      <main className="max-w-5xl mx-auto px-4 sm:px-8 pt-32 pb-20">
        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight">Blog</h1>
        <p className="mt-2 text-slate-600 dark:text-slate-400">Articles from the MoneyMinds team.</p>
        <ul className="mt-10 grid gap-5 sm:grid-cols-2">
          {BLOG_ARTICLES.map((article) => (
            <li key={article.id}>
              <Link
                to={`/blogs/${article.id}`}
                className="group flex h-full flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-6 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
              >
                <span className="text-xs font-semibold uppercase tracking-wide text-cyan-700 dark:text-cyan-400">{article.category}</span>
                <h2 className="mt-2 text-lg font-semibold leading-snug">{article.title}</h2>
                <p className="mt-2 flex-1 text-sm text-slate-600 dark:text-slate-400">{article.snippet}</p>
                <div className="mt-4 flex items-center gap-4 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1"><Calendar className="h-3.5 w-3.5" />{article.date}</span>
                  <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5" />{article.readTime}</span>
                  <span className="ml-auto inline-flex items-center gap-1 font-medium text-cyan-700 dark:text-cyan-400">Read<ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" /></span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </main>
      <InstitutionalFooter />
    </div>
  );
};
