import { useEffect } from "react";
import { Link } from "react-router-dom";

export function NotFoundPage() {
  useEffect(() => {
    document.title = "Page not found | MoneyMinds";
  }, []);
  return (
    <main className="min-h-screen grid place-items-center bg-[#fafafa] dark:bg-[#070b14] px-6 text-center text-slate-900 dark:text-slate-100">
      <div>
        <p className="text-sm font-semibold text-cyan-700 dark:text-cyan-400">404</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">Page not found</h1>
        <p className="mt-3 text-slate-600 dark:text-slate-400">The page you are looking for does not exist or has moved.</p>
        <Link to="/" className="mt-6 inline-block rounded-lg bg-cyan-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-cyan-500">Back to the home page</Link>
      </div>
    </main>
  );
}
