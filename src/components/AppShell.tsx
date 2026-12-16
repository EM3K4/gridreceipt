import type { ReactNode } from "react";
import {
  Activity, ArrowUpRight, Bell, CircleHelp, LayoutDashboard, LogOut, Map, Moon, Sun,
  UserRound, Zap,
} from "lucide-react";
import { motion } from "framer-motion";
import type { PageKey } from "../App";

const navigation: { key: PageKey; label: string; icon: typeof LayoutDashboard }[] = [
  { key: "home", label: "Overview", icon: LayoutDashboard },
  { key: "map", label: "Reliability map", icon: Map },
  { key: "activity", label: "Community activity", icon: Activity },
  { key: "profile", label: "Profile & privacy", icon: UserRound },
];

interface AppShellProps {
  children: ReactNode;
  activePage: PageKey;
  onNavigate: (page: PageKey) => void;
  onReport: () => void;
  dark: boolean;
  onToggleTheme: () => void;
  demoMode?: boolean;
  profileName?: string;
  profileSubtitle?: string;
  areaName?: string;
  onSignOut?: () => void;
  signOutLabel?: string;
}

export function AppShell({ children, activePage, onNavigate, onReport, dark, onToggleTheme, demoMode = true, profileName, profileSubtitle, areaName, onSignOut, signOutLabel }: AppShellProps) {
  return (
    <div className="app-frame">
      <aside className="sidebar">
        <button className="brand-lockup" onClick={() => onNavigate("home")} aria-label="GridReceipt home">
          <span className="brand-mark"><Zap size={19} fill="currentColor" /></span>
          <span className="brand-wordmark">grid<span>receipt</span><small>Making reliability measurable.</small></span>
        </button>

        <div className="workspace-label">WORKSPACE</div>
        <nav className="side-nav" aria-label="Primary navigation">
          {navigation.map(({ key, label, icon: Icon }) => (
            <button key={key} className={`nav-item${activePage === key ? " nav-item--active" : ""}`} onClick={() => onNavigate(key)}>
              <Icon size={18} strokeWidth={1.9} /><span>{label}</span>
              {activePage === key && <motion.i layoutId="nav-indicator" className="nav-indicator" />}
            </button>
          ))}
        </nav>

        <div className="sidebar-spacer" />
        <div className="sidebar-integrity">
          <div className="integrity-icon"><CircleHelp size={16} /></div>
          <div><strong>Data with context</strong><p>Snapshots are not a live supply reading.</p></div>
        </div>
        <div className="sidebar-footer">
          <span className="avatar avatar--nav">GR</span>
          <div className="sidebar-footer__text"><strong>{profileName ?? "Guest workspace"}</strong><span>{profileSubtitle ?? "Demonstration mode"}</span></div>
          {onSignOut ? <button className="sidebar-signout" onClick={onSignOut} aria-label={signOutLabel ?? "Sign out"} title={signOutLabel ?? "Sign out"}><LogOut size={15} /></button> : <span className="online-dot" aria-label="Demo mode" />}
        </div>
      </aside>

      <section className="content-column">
        <header className="topbar">
          <div className="mobile-brand">
            <span className="brand-mark"><Zap size={17} fill="currentColor" /></span>
            <span>grid<span>receipt</span></span>
          </div>
          <div className="topbar-area">
            <span className="area-pin"><Map size={15} /></span>
            <span className="topbar-area__label">VIEWING AREA</span>
            <strong>{areaName ?? (demoMode ? "Ikeja, Lagos" : "Your records")}</strong>
            {demoMode && <span className="demo-mini">DEMO</span>}
          </div>
          <div className="topbar-actions">
            <button className="icon-button topbar-help" aria-label="Help and guidance"><CircleHelp size={18} /></button>
            <button className="icon-button topbar-bell" aria-label="Notifications"><Bell size={18} /><span /></button>
            <button className="theme-toggle" onClick={onToggleTheme} aria-label={`Switch to ${dark ? "light" : "dark"} theme`}>
              {dark ? <Sun size={16} /> : <Moon size={16} />}<span>{dark ? "Light" : "Dark"}</span>
            </button>
            <button className="topbar-profile" onClick={() => onNavigate("profile")} aria-label="Open profile and privacy">
              <span className="avatar">GR</span><ArrowUpRight size={14} />
            </button>
          </div>
        </header>

        <main className="main-content">{children}</main>
      </section>

      <button className="quick-report" onClick={onReport}><Zap size={18} fill="currentColor" /><span>Report outage</span></button>

      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        {navigation.filter((item) => item.key !== "profile").map(({ key, icon: Icon }) => (
          <button key={key} className={`mobile-nav-item${activePage === key ? " mobile-nav-item--active" : ""}`} onClick={() => onNavigate(key)}>
            <Icon size={19} strokeWidth={1.8} /><span>{key === "home" ? "Home" : key === "map" ? "Map" : "Activity"}</span>
          </button>
        ))}
        <button className={`mobile-nav-item${activePage === "profile" ? " mobile-nav-item--active" : ""}`} onClick={() => onNavigate("profile")}>
          <UserRound size={19} strokeWidth={1.8} /><span>Profile</span>
        </button>
      </nav>
    </div>
  );
}
