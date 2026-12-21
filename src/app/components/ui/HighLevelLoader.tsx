import { useEffect, useState } from "react";
import logoImg from "@/assets/logo.png";

interface HighLevelLoaderProps {
  onComplete?: () => void;
  minDuration?: number; // Minimum milliseconds to show
  statusText?: string;
}

// A plain, brief loading screen: logo, a small spinner and a short fade-out.
export function HighLevelLoader({ onComplete, minDuration = 700, statusText = "Loading…" }: HighLevelLoaderProps) {
  const [isExiting, setIsExiting] = useState(false);

  useEffect(() => {
    let done: ReturnType<typeof setTimeout> | undefined;
    const start = setTimeout(() => {
      setIsExiting(true);
      done = setTimeout(() => onComplete?.(), 250);
    }, minDuration);
    return () => {
      clearTimeout(start);
      if (done) clearTimeout(done);
    };
  }, [minDuration, onComplete]);

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed inset-0 z-[99999] flex flex-col items-center justify-center gap-5 bg-background transition-opacity duration-200 ${
        isExiting ? "opacity-0 pointer-events-none" : "opacity-100"
      }`}
    >
      <img src={logoImg} alt="MoneyMinds" className="h-14 w-14 object-contain" />
      <div className="h-7 w-7 rounded-full border-2 border-slate-200 border-t-emerald-600 animate-spin motion-reduce:animate-none dark:border-slate-700 dark:border-t-emerald-400" />
      <span className="text-sm text-muted-foreground">{statusText}</span>
    </div>
  );
}
