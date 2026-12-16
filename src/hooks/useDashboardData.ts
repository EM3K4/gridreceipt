import { useCallback, useEffect, useState } from "react";
import { fetchDashboardData, type DashboardData } from "../lib/data";
import type { AccountType } from "../lib/profiles";
import { supabase } from "../lib/supabase";

const empty: DashboardData = { areas: [], events: [], expenses: [], businessImpact: [] };

export function useDashboardData(userId: string, accountType: AccountType) {
  const [data, setData] = useState<DashboardData>(empty);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  const refresh = useCallback(() => setRevision((current) => current + 1), []);

  useEffect(() => {
    let active = true;
    if (!supabase) {
      setData(empty);
      setLoading(false);
      setError("Supabase is not configured.");
      return () => { active = false; };
    }
    setLoading(true);
    setError(null);
    void fetchDashboardData(supabase, userId, accountType).then((next) => {
      if (active) setData(next);
    }).catch(() => {
      if (active) setError("We couldn't load your records. Check your connection and try again.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [userId, accountType, revision]);

  return { data, loading, error, refresh };
}
