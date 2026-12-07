import { Component, type ReactNode } from "react";

// Without this, any rendering error leaves visitors with a blank page.
export class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="min-h-screen grid place-items-center p-6 text-center bg-white text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <div className="space-y-4 max-w-sm">
          <h1 className="text-xl font-semibold">Something went wrong</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">This page could not be displayed. Reload to try again.</p>
          <div className="flex justify-center gap-3">
            <button type="button" onClick={() => window.location.reload()} className="px-4 py-2 text-sm font-semibold bg-slate-900 text-white dark:bg-white dark:text-slate-900">Reload</button>
            <a href="/" className="px-4 py-2 text-sm font-semibold border border-slate-300 dark:border-slate-700">Home</a>
          </div>
        </div>
      </div>
    );
  }
}
