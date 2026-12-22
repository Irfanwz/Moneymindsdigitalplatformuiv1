import { Info } from "lucide-react";

export const AI_DISCLAIMER =
  "AI-generated content is general information, not personal investment advice. It can be wrong or out of date. Check the sources and speak to a qualified advisor before making investment decisions.";

/** Shown wherever AI research, agent results or AI signal analysis appear (UAT F-AI-04). */
export function AiDisclaimer({ className = "" }: { className?: string }) {
  return (
    <p
      role="note"
      data-testid="ai-disclaimer"
      className={`flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/20 dark:text-amber-200 ${className}`}
    >
      <Info className="h-3.5 w-3.5 mt-0.5 flex-shrink-0" />
      <span>{AI_DISCLAIMER}</span>
    </p>
  );
}
