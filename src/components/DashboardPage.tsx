import { lazy, Suspense } from "react";
import {
  ArrowDownRight, ArrowRight, ArrowUpRight, BatteryMedium, CircleHelp, Clock3,
  Fuel, MapPin, Radio, ShieldCheck, Sparkles, Zap,
} from "lucide-react";
import { motion } from "framer-motion";
import { demoActivity, demoMetrics, demoSupplySnapshots } from "../data/demo";
import { CountReadout, MixedReadout } from "./Readout";
const ReliabilityMap = lazy(() => import("./ReliabilityMap").then((module) => ({ default: module.ReliabilityMap })));

interface DashboardPageProps {
  onOpenMap: () => void;
  onOpenActivity: () => void;
  onReport: () => void;
}

function Sparkline({ values }: { values: number[] }) {
  const max = Math.max(...values);
  const min = Math.min(...values);
  const points = values.map((value, index) => `${(index / (values.length - 1)) * 100},${34 - ((value - min) / (max - min || 1)) * 28}`).join(" ");
  return (
    <svg className="sparkline" viewBox="0 0 100 38" preserveAspectRatio="none" aria-label="Illustrative snapshot trend">
      <defs><linearGradient id="spark-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="currentColor" stopOpacity=".22" /><stop offset="100%" stopColor="currentColor" stopOpacity="0" /></linearGradient></defs>
      <polygon points={`0,38 ${points} 100,38`} fill="url(#spark-fill)" />
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.8" vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function DashboardPage({ onOpenMap, onOpenActivity, onReport }: DashboardPageProps) {
  return (
    <motion.div className="page-stack" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.32 }}>
      <section className="welcome-row">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" /> AREA INTELLIGENCE <span className="eyebrow-dot">·</span> DEMONSTRATION</div>
          <h1>Electricity, <span>made visible.</span></h1>
          <p className="welcome-copy">A clearer picture of reliability, built from community reports.</p>
        </div>
        <button className="area-select" aria-label="Select demonstration area" onClick={onOpenMap}>
          <span className="area-select__icon"><MapPin size={17} /></span>
          <span><small>SELECTED AREA</small><strong>Ikeja, Lagos</strong></span>
          <ArrowUpRight size={15} className="area-select__arrow" />
        </button>
      </section>

      <section className="dashboard-grid" aria-label="Demonstration dashboard">
        <div className="dashboard-primary">
          <article className="snapshot-card">
            <div className="snapshot-card__glow" />
            <div className="snapshot-topline">
              <span className="snapshot-label"><span className="snapshot-live-dot" /> LATEST COMMUNITY SNAPSHOT</span>
              <span className="demo-tag demo-tag--dark">DEMO DATA</span>
            </div>
            <div className="snapshot-main">
              <div className="snapshot-icon"><Radio size={21} /></div>
              <div><span className="snapshot-overline">Most recent sample</span><h2>Electricity unavailable</h2><p>Reported by a community member <span>·</span> 18 min ago</p></div>
            </div>
            <div className="snapshot-bottom">
              <div className="snapshot-footnote"><CircleHelp size={14} /><span>A point-in-time report, not a continuous supply reading.</span></div>
              <button className="text-button text-button--light" onClick={onOpenActivity}>View activity <ArrowRight size={14} /></button>
            </div>
          </article>

          <div className="section-title-row section-title-row--metrics">
            <div><h2>Area at a glance</h2><span className="section-subtitle">Illustrative sample · last 7 days</span></div>
            <span className="demo-pill"><Sparkles size={12} /> DEMONSTRATION</span>
          </div>
          <div className="metric-grid">
            <article className="metric-card metric-card--index">
              <div className="metric-card__top"><span className="metric-icon metric-icon--green"><BatteryMedium size={17} /></span><span className="metric-trend"><ArrowUpRight size={13} /> {demoMetrics.indexChange}</span></div>
              <div className="metric-value"><CountReadout value={demoMetrics.reliabilityIndex} /><small>/100</small></div>
              <div className="metric-label">Reliability index <CircleHelp size={12} /></div>
              <div className="metric-caption">Illustrative composite indicator</div>
              <div className="index-bar"><span style={{ width: `${demoMetrics.reliabilityIndex}%` }} /></div>
            </article>
            <article className="metric-card">
              <div className="metric-card__top"><span className="metric-icon metric-icon--orange"><Zap size={16} /></span><span className="metric-context">7 DAYS</span></div>
              <div className="metric-value"><CountReadout value={demoMetrics.weeklyReports} /><small className="metric-unit">reports</small></div>
              <div className="metric-label">Community outage reports</div>
              <div className="metric-caption">Reports are not unique outage counts</div>
            </article>
            <article className="metric-card">
              <div className="metric-card__top"><span className="metric-icon metric-icon--blue"><Clock3 size={16} /></span><span className="metric-context">REPORTED</span></div>
              <div className="metric-value metric-value--compact"><MixedReadout text={demoMetrics.medianDuration} /></div>
              <div className="metric-label">Median reported duration</div>
              <div className="metric-caption">Based on illustrative restored reports</div>
            </article>
          </div>

          <article className="chart-card">
            <div className="chart-card__heading"><div><div className="chart-title">Community snapshots</div><div className="chart-description">Example responses over the past 12 checks</div></div><span className="demo-tag">SAMPLE</span></div>
            <div className="chart-visual"><div className="chart-y-labels"><span>Available</span><span>Unsure</span><span>Unavailable</span></div><div className="chart-plot"><div className="chart-gridline chart-gridline--one" /><div className="chart-gridline chart-gridline--two" /><div className="chart-gridline chart-gridline--three" /><Sparkline values={demoSupplySnapshots} /><div className="chart-x-labels"><span>Earlier</span><span>Recent</span></div></div></div>
            <div className="chart-footnote"><CircleHelp size={13} /><span>Responses are snapshots. This chart does not estimate continuous electricity availability.</span></div>
          </article>
        </div>

        <aside className="dashboard-secondary">
          <article className="map-preview-card">
            <div className="section-title-row map-preview-heading"><div><h2>Nearby areas</h2><span className="section-subtitle">Area-level, illustrative</span></div><button className="icon-button map-open-button" onClick={onOpenMap} aria-label="Open full reliability map"><ArrowUpRight size={17} /></button></div>
            <div className="map-preview"><Suspense fallback={<div className="map-loading">Loading area map…</div>}><ReliabilityMap /></Suspense></div>
            <div className="map-legend">
              <span><i className="legend-dot legend-dot--reliable" /> Reliable</span>
              <span><i className="legend-dot legend-dot--unstable" /> Unstable</span>
              <span><i className="legend-dot legend-dot--insufficient" /> Insufficient data</span>
            </div>
            <div className="map-preview-footer"><span>Individual locations are never shown.</span><button className="text-button" onClick={onOpenMap}>Explore map <ArrowRight size={14} /></button></div>
          </article>

          <article className="expense-card">
            <div className="section-title-row expense-heading"><div><h2>Alternative energy spend</h2><span className="section-subtitle">Illustrative community sample</span></div><span className="metric-icon metric-icon--violet"><Fuel size={17} /></span></div>
            <div className="expense-total"><MixedReadout text={demoMetrics.alternativeSpend} /><span>NGN</span></div>
            <div className="expense-period">Example expenses reported this week</div>
            <div className="expense-progress"><span /></div>
            <div className="expense-meta"><span><ArrowDownRight size={13} /> From sample reports</span><span>DEMO</span></div>
          </article>

          <article className="activity-card">
            <div className="section-title-row activity-heading"><div><h2>Recent activity</h2><span className="section-subtitle">Community contributions</span></div><button className="icon-button map-open-button" onClick={onOpenActivity} aria-label="View all activity"><ArrowUpRight size={17} /></button></div>
            <div className="activity-list activity-list--compact">
              {demoActivity.slice(0, 3).map((item, index) => (
                <div className="activity-item" key={item.id}>
                  <span className={`activity-marker activity-marker--${item.type}`}>{item.type === "restored" ? <ShieldCheck size={14} /> : item.type === "pulse" ? <Radio size={14} /> : <Zap size={14} />}</span>
                  <div className="activity-item__body"><strong>{item.title}</strong><span>{item.detail}</span></div>
                  <time>{item.time}</time>
                  {index < 2 && <i className="activity-connector" />}
                </div>
              ))}
            </div>
            <button className="activity-view-all" onClick={onOpenActivity}>All activity <ArrowRight size={14} /></button>
          </article>

          <button className="report-inline" onClick={onReport}><span className="report-inline__icon"><Zap size={17} fill="currentColor" /></span><span><strong>Experienced an outage?</strong><small>Add a community report</small></span><ArrowRight size={16} /></button>
        </aside>
      </section>
      <footer className="page-footnote"><span>GridReceipt is designed around transparent, community-sourced evidence.</span><span>© GridReceipt · Demonstration workspace</span></footer>
    </motion.div>
  );
}
