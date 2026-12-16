export type AreaReliabilityState = "reliable" | "unstable" | "insufficient";

export interface DemoArea {
  id: string;
  name: string;
  locality: string;
  state: AreaReliabilityState;
  index: number | null;
  reports: number;
  position: [number, number];
}

// Layout-only examples. These figures and coordinates are illustrative, not live reports.
export const demoAreas: DemoArea[] = [
  { id: "ikeja", name: "Ikeja", locality: "Lagos", state: "unstable", index: 62, reports: 18, position: [6.6018, 3.3515] },
  { id: "yaba", name: "Yaba", locality: "Lagos", state: "reliable", index: 81, reports: 12, position: [6.5158, 3.3745] },
  { id: "surulere", name: "Surulere", locality: "Lagos", state: "insufficient", index: null, reports: 2, position: [6.4969, 3.3515] },
  { id: "lekki", name: "Lekki", locality: "Lagos", state: "unstable", index: 54, reports: 9, position: [6.4474, 3.4723] },
  { id: "agege", name: "Agege", locality: "Lagos", state: "insufficient", index: null, reports: 1, position: [6.6157, 3.3192] },
];

export const demoActivity = [
  { id: "a1", type: "outage", title: "Outage reported", detail: "Ikeja · Community report", time: "12 min ago", icon: "zap" },
  { id: "a2", type: "pulse", title: "PulseCheck response", detail: "Yaba · Snapshot response", time: "28 min ago", icon: "pulse" },
  { id: "a3", type: "restored", title: "Restoration recorded", detail: "Ikeja · 2h 14m duration", time: "46 min ago", icon: "check" },
  { id: "a4", type: "outage", title: "Outage reported", detail: "Lekki · Community report", time: "1 hr ago", icon: "zap" },
];

export const demoMetrics = {
  reliabilityIndex: 62,
  indexChange: "+4",
  weeklyReports: 18,
  medianDuration: "3h 18m",
  alternativeSpend: "₦24,500",
  weeklyPulseChecks: 42,
};

export const demoSupplySnapshots = [32, 48, 42, 63, 57, 75, 66, 84, 60, 72, 49, 68];
