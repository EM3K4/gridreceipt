import { lazy, Suspense, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Activity, ArrowRight, Building2, CheckCircle2, CircleHelp, Clock3, Fuel, MapPin, Plus, Radio, ShieldCheck, UserRound, Zap } from "lucide-react";
import { motion } from "framer-motion";
import type { PageKey } from "../App";
import type { Area, DashboardData, ElectricityEvent, Expense } from "../lib/data";
import { areaLabel, formatCurrencyAmount } from "../lib/data";
import { expenseCategoryLabel } from "../lib/expenseReport";
import { formatDuration, isOutageOngoing } from "../lib/outageReport";
import type { Profile } from "../lib/profiles";
import { useAuth } from "./AuthProvider";
import { PulseCheckCard } from "./PulseCheckCard";
import { CountReadout, MixedReadout } from "./Readout";

const AreasMap = lazy(() => import("./AreasMap").then((module) => ({ default: module.AreasMap })));

export function QueryStatus({ loading, error, retry }: { loading: boolean; error: string | null; retry: () => void }) {
  if (loading) return <div className="query-state" role="status"><span className="query-spinner" /> Loading your private records…</div>;
  if (error) return <div className="query-state query-state--error" role="alert"><strong>Data unavailable</strong><span>{error}</span><button className="outline-button" onClick={retry}>Try again</button></div>;
  return null;
}

function areaName(id: string, areas: Area[]) {
  const area = areas.find((item) => item.id === id);
  return area ? areaLabel(area) : "Area no longer available";
}

function dateLabel(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function StatusPill({ event }: { event: ElectricityEvent }) {
  return <span className={`record-status${event.restored_at ? " record-status--restored" : " record-status--open"}`}>{event.restored_at ? "Restoration recorded" : "Marked ongoing"}</span>;
}

function restorationSummary(event: ElectricityEvent) {
  if (!event.restored_at) return "";
  const duration = formatDuration(event.started_at, event.restored_at);
  return `Restored ${dateLabel(event.restored_at)}${duration ? ` · lasted ${duration}` : ""}`;
}

function EventRows({ events, areas, limit, onRestore }: { events: ElectricityEvent[]; areas: Area[]; limit?: number; onRestore?: (event: ElectricityEvent) => void }) {
  const list = limit ? events.slice(0, limit) : events;
  if (!list.length) return <div className="real-empty"><Zap size={17} /><strong>No outage reports yet</strong><span>Your submitted reports will appear here.</span></div>;
  return <div className="real-record-list">{list.map((event) => <article className="real-record" key={event.id}>
    <span className="real-record-icon"><Zap size={16} /></span><div className="real-record-copy"><strong>{areaName(event.area_id, areas)}</strong><span>Started {dateLabel(event.started_at)} · submitted {dateLabel(event.reported_at)}</span>{event.restored_at && <span>{restorationSummary(event)}</span>}{event.description && <p>{event.description}</p>}{onRestore && isOutageOngoing(event) && <button type="button" className="text-button record-action" onClick={() => onRestore(event)}>Mark as restored</button>}</div><StatusPill event={event} />
  </article>)}</div>;
}

function ExpenseRows({ expenses, limit }: { expenses: Expense[]; limit?: number }) {
  const list = limit ? expenses.slice(0, limit) : expenses;
  if (!list.length) return <div className="real-empty"><Fuel size={17} /><strong>No expenses recorded</strong><span>Add what you spend on fuel, repairs or other power.</span></div>;
  return <div className="real-record-list">{list.map((expense) => <article className="real-record" key={expense.id}>
    <span className="real-record-icon real-record-icon--expense"><Fuel size={16} /></span><div className="real-record-copy"><strong>{expenseCategoryLabel(expense.category)}</strong><span>{dateLabel(expense.occurred_at)}{expense.description ? ` · ${expense.description}` : ""}</span></div><strong className="expense-record-amount">{formatCurrencyAmount(Number(expense.amount), expense.currency_code)}</strong>
  </article>)}</div>;
}

function CurrencyTotals({ expenses }: { expenses: Expense[] }) {
  const totals = useMemo(() => expenses.reduce<Record<string, number>>((all, expense) => {
    all[expense.currency_code] = (all[expense.currency_code] ?? 0) + Number(expense.amount);
    return all;
  }, {}), [expenses]);
  if (!Object.keys(totals).length) return <div className="real-empty real-empty--compact"><Fuel size={16} /><span>No personal expense data yet.</span></div>;
  return <div className="currency-totals">{Object.entries(totals).map(([currency, total]) => <div key={currency}><span>{currency} recorded</span><strong><MixedReadout text={formatCurrencyAmount(total, currency)} /></strong></div>)}</div>;
}

// Community overview built only from what the deployed schema holds: configured areas and their centroids.
// No area-level reliability aggregate exists yet, so every area is counted as insufficient evidence.
function CommunityOverview({ areas, onNavigate }: { areas: Area[]; onNavigate: (page: PageKey) => void }) {
  const mapped = areas.filter((area) => area.centroid_latitude != null && area.centroid_longitude != null).length;
  return <section className="intel-card" aria-labelledby="intel-title">
    <div className="intel-card__top"><span className="intel-kicker"><span className="intel-dot" /> COMMUNITY OVERVIEW</span><span className="evidence-chip"><span className="evidence-chip__dot" /> Evidence building</span></div>
    <h2 id="intel-title" className="intel-title">Area reliability will appear here once the evidence supports it.</h2>
    <p className="intel-copy">GridReceipt publishes an area rating only when reviewed outage reports and PulseCheck answers are strong enough. Until then, every area is shown as insufficient evidence rather than guessed.</p>
    <div className="intel-stats">
      <div className="intel-stat"><span className="intel-stat__value"><CountReadout value={areas.length} /></span><span className="intel-stat__label">{areas.length === 1 ? "Area configured" : "Areas configured"}</span></div>
      <div className="intel-stat"><span className="intel-stat__value"><CountReadout value={mapped} /></span><span className="intel-stat__label">On the map</span></div>
      <div className="intel-stat intel-stat--muted"><span className="intel-stat__value"><span className="digits"><span className="digits__ghost" aria-hidden="true">88</span><span className="digits__lit" aria-hidden="true">--</span></span><span className="sr-only">None</span></span><span className="intel-stat__label">Area ratings published</span></div>
    </div>
    <div className="evidence-scale" aria-label={`Reliability evidence: ${areas.length} ${areas.length === 1 ? "area" : "areas"} with insufficient evidence; none rated poor, inconsistent or good.`}>
      <div className="evidence-scale__bar" aria-hidden="true"><span className="evidence-scale__fill" /></div>
      <ul className="evidence-scale__legend" aria-hidden="true">
        <li><i className="legend-dot legend-dot--poor" /> Poor <b>0</b></li>
        <li><i className="legend-dot legend-dot--unstable" /> Inconsistent <b>0</b></li>
        <li><i className="legend-dot legend-dot--reliable" /> Good <b>0</b></li>
        <li><i className="legend-dot legend-dot--insufficient" /> Insufficient evidence <b>{areas.length}</b></li>
      </ul>
    </div>
    <div className="intel-card__actions"><button className="text-button text-button--light" onClick={() => onNavigate("map")}>Explore the area directory <ArrowRight size={15} /></button></div>
  </section>;
}

function AreaMapPreview({ areas, onNavigate }: { areas: Area[]; onNavigate: (page: PageKey) => void }) {
  return <section className="profile-card area-preview-card">
    <div className="section-title-row"><div><h2>Area map</h2><span className="section-subtitle">Area centroids only, never individual locations</span></div><button className="text-button" onClick={() => onNavigate("map")}>Open map <ArrowRight size={15} /></button></div>
    {areas.length
      ? <div className="area-preview-map"><Suspense fallback={<div className="map-loading">Loading area map…</div>}><AreasMap areas={areas} /></Suspense></div>
      : <div className="real-empty"><MapPin size={18} /><strong>No areas configured yet</strong><span>Area references will appear here when they are added to GridReceipt.</span></div>}
    <div className="map-legend"><span><i className="legend-dot legend-dot--insufficient" /> Insufficient evidence: no rating yet</span></div>
  </section>;
}

export function AuthDashboard({ profile, data, loading, error, retry, onNavigate, onReport, onRestore, onAddExpense }: {
  profile: Profile; data: DashboardData; loading: boolean; error: string | null; retry: () => void;
  onNavigate: (page: PageKey) => void; onReport: () => void; onRestore: (event: ElectricityEvent) => void; onAddExpense: () => void;
}) {
  const openCount = data.events.filter((event) => !event.restored_at).length;
  const latest = data.events[0];
  return <motion.div className="page-stack auth-data-page" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28 }}>
    <section className="welcome-row"><div><div className="eyebrow"><span className="eyebrow-line" /> ELECTRICITY INTELLIGENCE</div><h1>Welcome, <span>{profile.display_name}.</span></h1><p className="welcome-copy">Community reliability evidence, your hourly PulseCheck and your own records in one place.</p></div><button className="button-primary real-report-action" onClick={onReport}><Zap size={16} /> Report an outage</button></section>
    <QueryStatus loading={loading} error={error} retry={retry} />
    {!loading && !error && <>
      <div className="intel-grid">
        <CommunityOverview areas={data.areas} onNavigate={onNavigate} />
        <div className="intel-pulse"><PulseCheckCard userId={profile.id} areas={data.areas} /></div>
      </div>
      <AreaMapPreview areas={data.areas} onNavigate={onNavigate} />
      <div className="section-title-row section-title-row--metrics section-title-row--divider"><div><h2>Your records</h2><span className="section-subtitle">Private to your account, not community-wide counts</span></div><span className="account-pill">{profile.account_type === "business" ? "BUSINESS" : "HOUSEHOLD"}</span></div>
      <section className="metric-grid real-metric-grid" aria-label="Personal record counts">
        <article className="metric-card metric-card--index"><div className="metric-card__top"><span className="metric-icon metric-icon--green"><Zap size={16} /></span><span className="metric-context">YOUR ACCOUNT</span></div><div className="metric-value"><CountReadout value={data.events.length} /><small className="metric-unit">reports</small></div><div className="metric-label">Outage reports you created</div><div className="metric-caption">Not a community-wide count</div></article>
        <article className="metric-card"><div className="metric-card__top"><span className="metric-icon metric-icon--orange"><Activity size={16} /></span><span className="metric-context">YOUR ACCOUNT</span></div><div className="metric-value"><CountReadout value={openCount} /><small className="metric-unit">open</small></div><div className="metric-label">Reports without restoration</div><div className="metric-caption">Based on your saved report status</div></article>
        <article className="metric-card"><div className="metric-card__top"><span className="metric-icon metric-icon--violet"><Fuel size={16} /></span><span className="metric-context">YOUR ACCOUNT</span></div><div className="metric-value"><CountReadout value={data.expenses.length} /><small className="metric-unit">records</small></div><div className="metric-label">Energy expenses</div><div className="metric-caption">Amounts stay grouped by currency below</div></article>
      </section>
      <section className="profile-card latest-report-card"><div className="section-title-row"><div><h2>Your latest outage report</h2><span className="section-subtitle">A personal record, not a live area supply reading</span></div><span className="account-pill"><ShieldCheck size={12} /> PRIVATE</span></div>
        {latest ? <div className="latest-report"><span className={`latest-report__icon${latest.restored_at ? " latest-report__icon--restored" : ""}`}><Radio size={19} /></span><div className="latest-report__copy"><span className="latest-report__state">{latest.restored_at ? "Restoration recorded" : "Marked ongoing in your report"}</span><strong>{areaName(latest.area_id, data.areas)}</strong><span>Started {dateLabel(latest.started_at)} · submitted {dateLabel(latest.reported_at)}{latest.restored_at ? ` · ${restorationSummary(latest)}` : ""}</span>{isOutageOngoing(latest) && <button type="button" className="text-button record-action" onClick={() => onRestore(latest)}>Mark as restored</button>}</div></div>
          : <div className="real-empty real-empty--compact"><Radio size={16} /><span>No report yet. Report an outage you experienced to start your private record.</span></div>}
      </section>
      <div className="auth-dashboard-columns">
        <section className="profile-card"><div className="section-title-row"><div><h2>Your outage reports</h2><span className="section-subtitle">Only reports saved to your account</span></div><button className="text-button" onClick={() => onNavigate("activity")}>All activity <ArrowRight size={14} /></button></div><EventRows events={data.events} areas={data.areas} limit={3} onRestore={onRestore} /></section>
        <section className="profile-card"><div className="section-title-row"><div><h2>Your energy expenses</h2><span className="section-subtitle">Totals grouped by currency</span></div><button className="outline-button" onClick={onAddExpense}><Plus size={15} /> Add expense</button></div><CurrencyTotals expenses={data.expenses} /><ExpenseRows expenses={data.expenses} limit={3} /></section>
      </div>
      {profile.account_type === "business" && <section className="profile-card"><div className="section-title-row"><div><h2>Business impact</h2><span className="section-subtitle">Private business records</span></div><Building2 size={17} /></div>{data.businessImpact.length ? data.businessImpact.map((item) => <article className="real-record" key={item.id}><span className="real-record-icon"><Building2 size={16} /></span><div className="real-record-copy"><strong>{item.productive_hours_lost} productive hours reported lost</strong><span>{item.operations_stopped ? "Operations were marked stopped" : "Operations were marked active"} · {dateLabel(item.created_at)}</span></div>{item.estimated_financial_impact !== null && <span>{formatCurrencyAmount(Number(item.estimated_financial_impact), item.estimated_impact_currency_code ?? "NGN")} estimate</span>}</article>) : <div className="real-empty real-empty--compact"><Building2 size={16} /><span>No business impact records yet.</span></div>}</section>}
      {profile.account_type === "household" && <div className="business-activation-note"><ShieldCheck size={15} /><span>Business impact records are not requested for household profiles. Only a trusted server-side operation can assign business access.</span></div>}
    </>}
  </motion.div>;
}

export function AuthMapPage({ areas }: { areas: Area[] }) {
  const mappable = areas.filter((area) => area.centroid_latitude != null && area.centroid_longitude != null);
  return <motion.div className="page-stack subpage auth-data-page" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28 }}>
    <div className="subpage-heading"><div><div className="eyebrow"><span className="eyebrow-line" /> AREA DIRECTORY</div><h1>Areas, <span>with context.</span></h1><p>Configured area references from GridReceipt.</p></div><span className="account-pill">{areas.length} AREAS</span></div>
    <section className="map-explorer-card"><div className="map-toolbar"><div className="map-location-chip"><MapPin size={15} /><strong>Configured service areas</strong></div><span className="map-data-note-text">No live reliability overlay available</span></div>
      {areas.length ? <><div className="map-large-container"><Suspense fallback={<div className="map-loading">Loading area map…</div>}><AreasMap areas={areas} large /></Suspense></div><div className="area-directory-list">{areas.map((area) => <article className="real-record" key={area.id}><span className="real-record-icon"><MapPin size={15} /></span><div className="real-record-copy"><strong>{area.neighborhood_name ?? area.locality}</strong><span>{areaLabel(area)}</span></div><span className="insufficient-label">Reliability data unavailable</span></article>)}</div></> : <div className="real-empty real-empty--large"><MapPin size={21} /><strong>No areas configured yet</strong><span>Area references will appear here when they are added to GridReceipt.</span></div>}
      <div className="area-reference-note"><CircleHelp size={15} /><span>No reliability score or outage status is inferred from isolated PulseCheck snapshots. Map markers are only area centroids; individual user coordinates are never queried or shown.</span></div>
      {areas.length > 0 && mappable.length === 0 && <p className="small-muted">Configured areas do not yet have public centroids for mapping.</p>}
    </section>
  </motion.div>;
}

interface ActivityItem { id: string; date: string; title: string; detail: string; icon: ReactNode; outage?: ElectricityEvent; expense?: Expense }

export function AuthActivityPage({ data, onRestore, onDeleteExpense }: { data: DashboardData; onRestore: (event: ElectricityEvent) => void; onDeleteExpense: (expense: Expense) => void }) {
  const items = useMemo<ActivityItem[]>(() => [
    ...data.events.map((event): ActivityItem => ({ id: `outage-${event.id}`, date: event.reported_at, title: event.restored_at ? "Outage report · restoration recorded" : "Outage report · ongoing", detail: `${areaName(event.area_id, data.areas)} · started ${dateLabel(event.started_at)}${event.restored_at ? ` · ${restorationSummary(event).toLowerCase()}` : ""}`, icon: <Zap size={16} />, outage: event })),
    ...data.expenses.map((expense): ActivityItem => ({ id: `expense-${expense.id}`, date: expense.created_at, title: "Energy expense recorded", detail: `${expenseCategoryLabel(expense.category)} · ${formatCurrencyAmount(Number(expense.amount), expense.currency_code)} · paid ${dateLabel(expense.occurred_at)}${expense.description ? ` · ${expense.description}` : ""}`, icon: <Fuel size={16} />, expense })),
  ].sort((a, b) => Date.parse(b.date) - Date.parse(a.date)), [data]);
  return <motion.div className="page-stack subpage auth-data-page" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28 }}>
    <div className="subpage-heading"><div><div className="eyebrow"><span className="eyebrow-line" /> PRIVATE ACCOUNT RECORD</div><h1>Your activity, <span>in context.</span></h1><p>Only outages and expenses associated with your signed-in account.</p></div><span className="account-pill"><ShieldCheck size={13} /> PRIVATE</span></div>
    <section className="activity-page-card">{items.length ? <div className="activity-timeline">{items.map((item) => <article className="timeline-item" key={item.id}><span className="timeline-icon timeline-icon--outage">{item.icon}</span><div className="timeline-copy"><div className="timeline-title-row"><strong>{item.title}</strong><span className="private-tag">YOUR RECORD</span></div><p>{item.detail}</p>{item.outage && isOutageOngoing(item.outage) && <button type="button" className="text-button record-action" onClick={() => onRestore(item.outage!)}>Mark as restored</button>}{item.expense && <button type="button" className="text-button record-action" aria-label={`Delete expense: ${item.detail}`} onClick={() => onDeleteExpense(item.expense!)}>Delete</button>}</div><time>{dateLabel(item.date)}</time></article>)}</div> : <div className="real-empty real-empty--large"><Clock3 size={21} /><strong>No activity yet</strong><span>Your own outage reports and expenses will appear here as you add them.</span></div>}
      <div className="activity-privacy"><ShieldCheck size={15} /><span>Community activity is not shown here because individual private records are not exposed as a public feed.</span></div>
    </section>
  </motion.div>;
}

export function AuthProfilePage({ profile }: { profile: Profile }) {
  const { saveDisplayName, signOut } = useAuth();
  const [displayName, setDisplayName] = useState(profile.display_name);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const handleSignOut = async () => {
    setError("");
    try { await signOut(); }
    catch { setError("Sign out could not be completed. Check your connection and try again."); }
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (displayName.trim().length < 2) { setError("Display name must contain at least 2 characters."); return; }
    setBusy(true); setError(""); setNotice("");
    try { await saveDisplayName(displayName); setNotice("Display name updated."); }
    catch { setError("We couldn't update your profile. Please try again."); }
    finally { setBusy(false); }
  };
  return <motion.div className="page-stack subpage auth-data-page" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28 }}>
    <div className="subpage-heading"><div><div className="eyebrow"><span className="eyebrow-line" /> ACCOUNT & PRIVACY</div><h1>Profile & <span>privacy.</span></h1><p>Your profile is protected by the database's owner policies.</p></div><span className="account-pill">{profile.account_type.toUpperCase()}</span></div>
    <div className="profile-grid">
      <section className="profile-card profile-card--identity"><div className="profile-avatar"><UserRound size={26} /></div><div className="profile-identity-copy"><span className="private-tag">SIGNED IN</span><h2>{profile.display_name}</h2><p>Your profile belongs to this account.</p></div><button className="button-muted signout-action" onClick={() => void handleSignOut()}>Sign out</button></section>
      <section className="profile-card"><div className="profile-card-heading"><span className="profile-card-icon"><ShieldCheck size={17} /></span><div><h2>Profile details</h2><p>Only your display name can be edited here</p></div></div><form className="profile-edit-form" onSubmit={submit}><label htmlFor="profile-display-name">Display name</label><input id="profile-display-name" value={displayName} maxLength={80} onChange={(event) => setDisplayName(event.target.value)} /><label>Account type</label><div className="read-only-type"><span>{profile.account_type === "business" ? <Building2 size={15} /> : <UserRound size={15} />}{profile.account_type}</span><small>Assigned by trusted server-side operations</small></div>{error && <div className="auth-message auth-message--error" role="alert">{error}</div>}{notice && <div className="auth-message auth-message--success" role="status">{notice}</div>}<button className="button-primary" disabled={busy}>{busy ? "Saving…" : "Save display name"}<ArrowRight size={15} /></button></form></section>
      <section className="profile-card"><div className="profile-card-heading"><span className="profile-card-icon profile-card-icon--green"><CircleHelp size={17} /></span><div><h2>Data boundaries</h2><p>How GridReceipt keeps records appropriately scoped</p></div></div><div className="privacy-rule"><span><CheckCircle2 size={14} /></span><p>Outages, expenses, and business impact are fetched under your authenticated session and RLS policies.</p></div><div className="privacy-rule"><span><CheckCircle2 size={14} /></span><p>Profile account type is read-only in this app. Household users cannot grant themselves business access.</p></div><div className="privacy-rule"><span><CheckCircle2 size={14} /></span><p>Personal coordinates are not queried or shown on the area directory map.</p></div></section>
    </div>
  </motion.div>;
}
