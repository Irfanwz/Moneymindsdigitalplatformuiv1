import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Download, Trash2 } from "lucide-react";
import { Header } from "@/app/components/Header";
import { InstitutionalFooter } from "@/app/components/footer/InstitutionalFooter";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { useAuth } from "@/app/contexts/AuthContext";
import { request } from "@/app/lib/api";

// Your data: download a copy, or delete the account (PIPEDA access and erasure).
export const PrivacyDataPage: React.FC = () => {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState("");
  const [confirm, setConfirm] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [needsOtp, setNeedsOtp] = useState(false);
  const [error, setError] = useState("");

  async function download() {
    setBusy("export");
    try {
      const data = await request<unknown>("/api/privacy/export");
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "moneyminds-my-data.json";
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Your data was downloaded.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Your data could not be downloaded.");
    } finally {
      setBusy("");
    }
  }

  async function deleteAccount(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setBusy("delete");
    try {
      await request("/api/privacy/delete-account", { method: "POST", body: JSON.stringify({ confirm, password, ...(otp && { otp }) }) });
      toast.success("Your account has been deleted.");
      logout();
      navigate("/");
    } catch (e: any) {
      if (e?.code === "TWO_FACTOR_REQUIRED") setNeedsOtp(true);
      setError(e instanceof Error ? e.message : "The account could not be deleted.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="min-h-screen bg-[#fafafa] dark:bg-[#070b14] text-slate-900 dark:text-slate-100">
      <Header />
      <main className="max-w-2xl mx-auto px-4 pt-32 pb-20 space-y-10">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Your data</h1>
          <p className="mt-2 text-slate-600 dark:text-slate-400">
            You can download a copy of the personal information MoneyMinds holds about you, or delete your account.
            See the <Link to="/privacy-policy" className="underline">Privacy Policy</Link> for details.
          </p>
        </div>

        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-6 space-y-3">
          <h2 className="text-lg font-semibold">Download my data</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">A JSON file with your account, profile, activity, payments and notifications. It never includes your password.</p>
          <Button onClick={download} disabled={busy === "export"}>
            <Download className="h-4 w-4 mr-2" />{busy === "export" ? "Preparing…" : "Download my data"}
          </Button>
        </section>

        <section className="rounded-2xl border border-red-300/60 dark:border-red-900/60 bg-white dark:bg-slate-900/60 p-6">
          <h2 className="text-lg font-semibold text-red-700 dark:text-red-400">Delete my account</h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            This removes your profile, application, documents, messages and activity, and cannot be undone.
            Payment, ledger and audit records are kept because the law requires it; they no longer show your name.
            If you own groups or trainings, delete those first.
          </p>
          <form onSubmit={deleteAccount} className="mt-4 space-y-3">
            <Input type="password" autoComplete="current-password" placeholder="Your password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            {needsOtp && <Input inputMode="numeric" maxLength={6} placeholder="6-digit authenticator code" value={otp} onChange={(e) => setOtp(e.target.value)} required />}
            <Input placeholder='Type DELETE to confirm' value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
            {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
            <Button type="submit" variant="destructive" disabled={busy === "delete" || confirm !== "DELETE" || !password}>
              <Trash2 className="h-4 w-4 mr-2" />{busy === "delete" ? "Deleting…" : "Delete my account"}
            </Button>
          </form>
        </section>
      </main>
      <InstitutionalFooter />
    </div>
  );
};
