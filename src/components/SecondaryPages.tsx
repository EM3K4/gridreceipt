import { lazy, Suspense, useMemo, useState } from "react";
import {
  ArrowRight, ArrowUpRight, Battery, Check, CheckCircle2,
  ChevronDown, CircleHelp, Download, Filter, LockKeyhole, MapPin,
  Radio, Shield, ShieldCheck, SlidersHorizontal, UserRound, Zap,
} from "lucide-react";
import { motion } from "framer-motion";
import { demoActivity, demoAreas, type AreaReliabilityState } from "../data/demo";
const ReliabilityMap = lazy(() => import("./ReliabilityMap").then((module) => ({ default: module.ReliabilityMap })));

const stateLabel: Record<AreaReliabilityState, string> = {
  reliable: "Reliable",
  unstable: "Unstable",
  insufficient: "Insufficient data",
};

// Evidence strength shown from the number of reports behind an area, so small samples read as tentative.
function SampleSize({ reports }: { reports: number }) {
  const level = reports >= 15 ? 3 : reports >= 5 ? 2 : 1;
  const label = level === 3 ? "Stronger sample" : level === 2 ? "Moderate sample" : "Small sample";
  return <span className={`sample-size sample-size--${level}`} title={`${label}: ${reports} ${reports === 1 ? "report" : "reports"}`}>
    <span className="sample-size__bars" aria-hidden="true"><i /><i /><i /></span>
    {reports} {reports === 1 ? "report" : "reports"} · {label.toLowerCase()}
  </span>;
}

export function MapPage() {
  const [filters, setFilters] = useState<AreaReliabilityState[]>(["reliable", "unstable", "insufficient"]);
  const toggle = (state: AreaReliabilityState) => setFilters((current) => current.includes(state) ? current.filter((entry) => entry !== state) : [...current, state]);

  return (
    <motion.div className="page-stack subpage" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
      <div className="subpage-heading"><div><div className="eyebrow"><span className="eyebrow-line" /> GEOGRAPHIC VIEW</div><h1>Reliability <span>map.</span></h1><p>Area-level patterns, with uncertainty kept visible.</p></div><span className="demo-pill"><span className="demo-pill-dot" /> DEMONSTRATION DATA</span></div>
      <div className="map-page-grid">
        <section className="map-explorer-card">
          <div className="map-toolbar"><div className="map-location-chip"><MapPin size={15} /><strong>Lagos, Nigeria</strong><ChevronDown size={14} /></div><button className="map-filter-button"><SlidersHorizontal size={15} /> Filters <span>{filters.length}</span></button></div>
          <div className="map-large-container"><Suspense fallback={<div className="map-loading">Loading area map…</div>}><ReliabilityMap large filteredStates={filters} /></Suspense></div>
          <div className="map-filter-row">
            {(["reliable", "unstable", "insufficient"] as AreaReliabilityState[]).map((state) => (
              <button className={`filter-chip${filters.includes(state) ? " filter-chip--selected" : ""}`} key={state} onClick={() => toggle(state)} aria-pressed={filters.includes(state)}>
                <i className={`legend-dot legend-dot--${state}`} />{stateLabel[state]} <span>{demoAreas.filter((area) => area.state === state).length}</span>
              </button>
            ))}
          </div>
          <div className="map-data-note"><CircleHelp size={15} /><span>States are based on this illustrative dataset. “Insufficient data” means there is not enough evidence to characterize an area—it does not mean poor reliability.</span></div>
          <div className="map-attribution-note">Map tiles © OpenStreetMap contributors. Markers represent area centroids; individual user locations are not displayed.</div>
        </section>
        <aside className="area-list-card">
          <div className="area-list-title"><div><h2>Areas in view</h2><span>Illustrative sample · {demoAreas.length} areas</span></div><span className="demo-tag">DEMO</span></div>
          <div className="area-list">
            {demoAreas.filter((area) => filters.includes(area.state)).map((area) => (
              <article className="area-row" key={area.id}>
                <span className={`area-state-icon area-state-icon--${area.state}`}><MapPin size={15} /></span>
                <div className="area-row__name"><strong>{area.name}</strong><span>{area.locality}</span><SampleSize reports={area.reports} /></div>
                <div className="area-row__score"><strong>{area.index === null ? "—" : area.index}</strong><span className={`state-text state-text--${area.state}`}>{stateLabel[area.state]}</span></div>
                <ArrowUpRight size={14} className="area-row__arrow" />
              </article>
            ))}
            {filters.length === 0 && <div className="empty-state">Choose a category to show example areas.</div>}
          </div>
          <div className="area-list-callout"><ShieldCheck size={16} /><span>Map views show aggregated areas only. Household-level locations remain private.</span></div>
          <div className="area-list-legend"><span><i className="legend-dot legend-dot--reliable" /> Reliable</span><span><i className="legend-dot legend-dot--unstable" /> Unstable</span><span><i className="legend-dot legend-dot--insufficient" /> No data</span></div>
        </aside>
      </div>
      <div className="map-method-note"><strong>Reading this map</strong><span>Isolated PulseCheck answers are snapshots, not continuous supply measurements. GridReceipt keeps “not enough data” separate from an unstable or unreliable rating.</span></div>
    </motion.div>
  );
}

type ActivityFilter = "all" | "outage" | "pulse" | "restored";
const activityTabs: { id: ActivityFilter; label: string }[] = [
  { id: "all", label: "All activity" },
  { id: "outage", label: "Outages" },
  { id: "pulse", label: "PulseChecks" },
  { id: "restored", label: "Restorations" },
];

export function ActivityPage() {
  const [filter, setFilter] = useState<ActivityFilter>("all");
  const items = useMemo(() => filter === "all" ? demoActivity : demoActivity.filter((item) => item.type === filter), [filter]);
  return (
    <motion.div className="page-stack subpage" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
      <div className="subpage-heading"><div><div className="eyebrow"><span className="eyebrow-line" /> COMMUNITY RECORD</div><h1>Activity, <span>in context.</span></h1><p>Reports and point-in-time checks help build a shared record.</p></div><span className="demo-pill"><span className="demo-pill-dot" /> DEMONSTRATION DATA</span></div>
      <section className="activity-page-card">
        <div className="activity-page-toolbar"><div className="activity-tabs" role="tablist" aria-label="Filter activity">
          {activityTabs.map((tab) => <button key={tab.id} className={`activity-tab${filter === tab.id ? " activity-tab--active" : ""}`} onClick={() => setFilter(tab.id)} role="tab" aria-selected={filter === tab.id}>{tab.label}</button>)}
        </div><button className="outline-button"><Filter size={14} /> Date range <ChevronDown size={13} /></button></div>
        <div className="activity-timeline">
          <div className="timeline-date"><span>Today</span><i /></div>
          {items.map((item) => <article className="timeline-item" key={item.id}>
            <span className={`timeline-icon timeline-icon--${item.type}`}>{item.type === "restored" ? <CheckCircle2 size={17} /> : item.type === "pulse" ? <Radio size={17} /> : <Zap size={17} />}</span>
            <div className="timeline-copy"><div className="timeline-title-row"><strong>{item.title}</strong><span className="demo-tag">DEMO</span></div><p>{item.detail}</p>{item.type === "pulse" && <span className="snapshot-context"><CircleHelp size={12} /> Point-in-time response · not a continuous reading</span>}</div>
            <time>{item.time}</time>
          </article>)}
          {items.length === 0 && <div className="empty-state">No illustrative items in this category.</div>}
          <div className="timeline-date timeline-date--older"><span>Earlier this week</span><i /></div>
          <article className="timeline-item timeline-item--older"><span className="timeline-icon timeline-icon--outage"><Zap size={17} /></span><div className="timeline-copy"><div className="timeline-title-row"><strong>Outage reported</strong><span className="demo-tag">DEMO</span></div><p>Agege · Community report</p><span className="snapshot-context"><Shield size={12} /> Area-level detail only</span></div><time>Mon, 4:32 PM</time></article>
        </div>
        <div className="activity-privacy"><LockKeyhole size={15} /><span>Reports are shown at area level. Personal locations and respondent identities are not exposed.</span></div>
      </section>
    </motion.div>
  );
}

export function ProfilePage() {
  return (
    <motion.div className="page-stack subpage" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
      <div className="subpage-heading"><div><div className="eyebrow"><span className="eyebrow-line" /> YOUR DATA</div><h1>Profile & <span>privacy.</span></h1><p>Trust starts with clear boundaries around your information.</p></div><span className="demo-pill"><span className="demo-pill-dot" /> GUEST PREVIEW</span></div>
      <div className="profile-grid">
        <section className="profile-card profile-card--identity"><div className="profile-avatar"><UserRound size={26} /></div><div className="profile-identity-copy"><span className="demo-tag">PREVIEW</span><h2>Guest workspace</h2><p>Authentication is not connected in this build.</p></div><button className="button-muted" disabled>Account setup · coming next</button></section>
        <section className="profile-card"><div className="profile-card-heading"><span className="profile-card-icon"><LockKeyhole size={17} /></span><div><h2>Location privacy</h2><p>How area intelligence is protected</p></div></div><div className="privacy-rule"><span><Check size={14} /></span><p>Public map layers show area-level summaries, never household coordinates.</p></div><div className="privacy-rule"><span><Check size={14} /></span><p>Private locations and reports are restricted by database access policies.</p></div><div className="privacy-rule"><span><Check size={14} /></span><p>PulseCheck responses remain snapshots, not a live tracking signal.</p></div></section>
        <section className="profile-card"><div className="profile-card-heading"><span className="profile-card-icon profile-card-icon--green"><Battery size={17} /></span><div><h2>Data controls</h2><p>Available when account access is connected</p></div></div><div className="data-control-row"><div><strong>Download my data</strong><span>Account connection required</span></div><button className="icon-button" aria-label="Download unavailable" disabled><Download size={16} /></button></div><div className="data-control-row"><div><strong>Manage saved areas</strong><span>Account connection required</span></div><button className="icon-button" aria-label="Manage saved areas unavailable" disabled><ArrowRight size={16} /></button></div><div className="profile-note"><CircleHelp size={14} /><span>No profile data is loaded or stored in this demonstration workspace.</span></div></section>
      </div>
    </motion.div>
  );
}
