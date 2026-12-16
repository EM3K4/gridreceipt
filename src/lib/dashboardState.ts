import type { DashboardData } from "./data";

/**
 * Load state for the dashboard records. A refresh (after creating or restoring an outage) keeps
 * the records already on screen instead of replacing them with a spinner, and a failed refresh
 * does not hide records that loaded earlier.
 */
export interface DashboardLoadState {
  data: DashboardData;
  /** True once the records have loaded at least once. */
  loaded: boolean;
  fetching: boolean;
  error: string | null;
}

export const emptyDashboardData: DashboardData = { areas: [], events: [], expenses: [], businessImpact: [] };

export const initialDashboardLoadState: DashboardLoadState = {
  data: emptyDashboardData,
  loaded: false,
  fetching: true,
  error: null,
};

export type DashboardLoadAction =
  | { type: "FETCH_STARTED" }
  | { type: "FETCH_SUCCEEDED"; data: DashboardData }
  | { type: "FETCH_FAILED"; message: string };

export function reduceDashboardLoad(state: DashboardLoadState, action: DashboardLoadAction): DashboardLoadState {
  switch (action.type) {
    case "FETCH_STARTED":
      return { ...state, fetching: true, error: null };
    case "FETCH_SUCCEEDED":
      return { data: action.data, loaded: true, fetching: false, error: null };
    case "FETCH_FAILED":
      return { ...state, fetching: false, error: action.message };
  }
}

export interface DashboardStatus {
  /** First load in progress: nothing to show yet. */
  loading: boolean;
  /** First load failed: nothing to show. */
  error: string | null;
  /** A refresh failed but earlier records are still shown. */
  refreshError: string | null;
  refreshing: boolean;
}

export function selectDashboardStatus(state: DashboardLoadState): DashboardStatus {
  return {
    loading: !state.loaded && state.error === null,
    error: state.loaded ? null : state.error,
    refreshError: state.loaded ? state.error : null,
    refreshing: state.loaded && state.fetching,
  };
}
