import { useCallback, useEffect, useState } from "react";
import { getSavedStartups, setSavedStartups } from "@/app/lib/api";

const LEGACY_KEY = "savedStartups";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function legacyIds(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(LEGACY_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === "string" && UUID.test(id)) : [];
  } catch {
    return [];
  }
}

// The saved-startups watchlist lives on the server (per investor) so it follows the user to any device.
// A list saved earlier in this browser is imported once and then removed from local storage.
export function useSavedStartups(enabled: boolean) {
  const [saved, setSaved] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    (async () => {
      try {
        const legacy = legacyIds();
        const result = legacy.length ? await setSavedStartups(legacy.slice(0, 200), true) : await getSavedStartups();
        if (legacy.length) {
          try { localStorage.removeItem(LEGACY_KEY); } catch { /* storage unavailable */ }
        }
        if (active) setSaved(new Set(result.startupIds));
      } catch {
        /* keep an empty list; the next successful request refreshes it */
      }
    })();
    return () => { active = false; };
  }, [enabled]);

  // Returns true when the startup is now saved. Updates immediately and rolls back if the server refuses.
  const toggle = useCallback(async (startupId: string): Promise<boolean> => {
    const willSave = !saved.has(startupId);
    setSaved((prev) => { const next = new Set(prev); willSave ? next.add(startupId) : next.delete(startupId); return next; });
    try {
      const result = await setSavedStartups([startupId], willSave);
      setSaved(new Set(result.startupIds));
    } catch (error) {
      setSaved((prev) => { const next = new Set(prev); willSave ? next.delete(startupId) : next.add(startupId); return next; });
      throw error;
    }
    return willSave;
  }, [saved]);

  return { saved, toggle };
}
