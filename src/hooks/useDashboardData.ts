import { useCallback, useEffect, useReducer, useState } from "react";
import { fetchDashboardData } from "../lib/data";
import { initialDashboardLoadState, reduceDashboardLoad, selectDashboardStatus } from "../lib/dashboardState";
import type { AccountType } from "../lib/profiles";
import { supabase } from "../lib/supabase";

export function useDashboardData(userId: string, accountType: AccountType) {
  const [state, dispatch] = useReducer(reduceDashboardLoad, initialDashboardLoadState);
  const [revision, setRevision] = useState(0);

  const refresh = useCallback(() => setRevision((current) => current + 1), []);

  useEffect(() => {
    let active = true;
    if (!supabase) {
      dispatch({ type: "FETCH_FAILED", message: "Supabase is not configured." });
      return () => { active = false; };
    }
    dispatch({ type: "FETCH_STARTED" });
    void fetchDashboardData(supabase, userId, accountType).then((next) => {
      if (active) dispatch({ type: "FETCH_SUCCEEDED", data: next });
    }).catch(() => {
      if (active) dispatch({ type: "FETCH_FAILED", message: "We couldn't load your records. Check your connection and try again." });
    });
    return () => { active = false; };
  }, [userId, accountType, revision]);

  const { loading, error, refreshError, refreshing } = selectDashboardStatus(state);
  return { data: state.data, loading, error, refreshError, refreshing, refresh };
}
