import { useCallback, useEffect, useState } from "react";
import { AppShell } from "./components/AppShell";
import { AuthActivityPage, AuthDashboard, AuthMapPage, AuthProfilePage, QueryStatus } from "./components/AuthenticatedPages";
import { AuthLanding, AuthLoading, OnboardingPage, ProfileLoading } from "./components/AuthPages";
import { AuthProvider, useAuth } from "./components/AuthProvider";
import { DashboardPage } from "./components/DashboardPage";
import { DemoNotice } from "./components/DemoNotice";
import { ReportDialog } from "./components/ReportDialog";
import { RealReportDialog } from "./components/RealReportDialog";
import { ActivityPage, MapPage, ProfilePage } from "./components/SecondaryPages";
import { useDashboardData } from "./hooks/useDashboardData";
import { resolveProfileGate } from "./lib/profileState";
import { protectedPageForPath, protectedPagePaths } from "./lib/routes";

export type PageKey = "home" | "map" | "activity" | "profile";

function getInitialTheme() {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem("gridreceipt-theme") === "dark";
}

function useProtectedPage() {
  const [page, setPage] = useState(() => protectedPageForPath(window.location.pathname));
  useEffect(() => {
    const onPopState = () => setPage(protectedPageForPath(window.location.pathname));
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);
  const navigate = useCallback((nextPage: PageKey) => {
    const nextPath = protectedPagePaths[nextPage];
    if (window.location.pathname !== nextPath) window.history.pushState({}, "", nextPath);
    setPage(nextPage);
  }, []);
  return [page, navigate] as const;
}

function DemoWorkspace({ onExit }: { onExit: () => void }) {
  const [activePage, setActivePage] = useState<PageKey>("home");
  const [reportOpen, setReportOpen] = useState(false);
  const [dark, setDark] = useState(getInitialTheme);
  const [noticeVisible, setNoticeVisible] = useState(true);
  const toggleTheme = () => setDark((current) => {
    const next = !current;
    window.localStorage.setItem("gridreceipt-theme", next ? "dark" : "light");
    return next;
  });

  return <div className="app-root" data-theme={dark ? "dark" : "light"}>
    <AppShell activePage={activePage} onNavigate={setActivePage} onReport={() => setReportOpen(true)} dark={dark} onToggleTheme={toggleTheme} profileName="Guest workspace" profileSubtitle="Demonstration mode" onSignOut={onExit} signOutLabel="Exit demonstration">
      {noticeVisible && <DemoNotice onDismiss={() => setNoticeVisible(false)} />}
      {activePage === "home" && <DashboardPage onOpenMap={() => setActivePage("map")} onOpenActivity={() => setActivePage("activity")} onReport={() => setReportOpen(true)} />}
      {activePage === "map" && <MapPage />}
      {activePage === "activity" && <ActivityPage />}
      {activePage === "profile" && <ProfilePage />}
    </AppShell>
    <ReportDialog open={reportOpen} onClose={() => setReportOpen(false)} />
  </div>;
}

function AuthenticatedWorkspace() {
  const { user, profile, signOut } = useAuth();
  const { data, loading, error, refresh } = useDashboardData(user!.id, profile!.account_type);
  const [activePage, setActivePage] = useProtectedPage();
  const [reportOpen, setReportOpen] = useState(false);
  const [dark, setDark] = useState(getInitialTheme);
  const [signOutError, setSignOutError] = useState("");

  const toggleTheme = () => setDark((current) => {
    const next = !current;
    window.localStorage.setItem("gridreceipt-theme", next ? "dark" : "light");
    return next;
  });
  const handleSignOut = async () => {
    try { await signOut(); }
    catch { setSignOutError("Sign out could not be completed. Check your connection and try again."); }
  };

  return <div className="app-root" data-theme={dark ? "dark" : "light"}>
    <AppShell activePage={activePage} onNavigate={setActivePage} onReport={() => setReportOpen(true)} dark={dark} onToggleTheme={toggleTheme} demoMode={false} profileName={profile!.display_name} profileSubtitle={profile!.account_type === "business" ? "Business account" : "Household account"} areaName="Your records" onSignOut={() => void handleSignOut()}>
      {signOutError && <div className="auth-message auth-message--error" role="alert">{signOutError}</div>}
      {activePage === "home" && <AuthDashboard profile={profile!} data={data} loading={loading} error={error} retry={refresh} onNavigate={setActivePage} onReport={() => setReportOpen(true)} />}
      {activePage === "map" && <><QueryStatus loading={loading} error={error} retry={refresh} /><AuthMapPage areas={data.areas} /></>}
      {activePage === "activity" && <><QueryStatus loading={loading} error={error} retry={refresh} /><AuthActivityPage data={data} /></>}
      {activePage === "profile" && <AuthProfilePage profile={profile!} />}
    </AppShell>
    <RealReportDialog open={reportOpen} onClose={() => setReportOpen(false)} areas={data.areas} userId={user!.id} onCreated={refresh} />
  </div>;
}

function AppRoot() {
  const { loading, user, profile, profileUserId, profileLoading, profileError, reloadProfile, signOut } = useAuth();
  const [demo, setDemo] = useState(false);

  if (loading) return <AuthLoading />;
  if (!user) return demo ? <DemoWorkspace onExit={() => setDemo(false)} /> : <AuthLanding onDemo={() => setDemo(true)} />;
  const gate = resolveProfileGate({ profile, profileUserId, profileLoading, profileError }, user.id);
  if (gate === "loading") return <ProfileLoading message="Checking your profile and access…" />;
  if (gate === "error") return <main className="auth-recovery"><div className="auth-card"><div className="auth-card-kicker">PROFILE ACCESS</div><h2>We couldn't load your profile.</h2><p className="auth-card-intro">Your private workspace stays locked until the profile check succeeds.</p><div className="auth-message auth-message--error" role="alert">{profileError}</div><div className="auth-recovery-actions"><button className="button-primary" onClick={() => void reloadProfile()}>Try again</button><button className="button-muted" onClick={() => void signOut()}>Sign out</button></div></div></main>;
  if (gate === "onboarding") return <OnboardingPage />;
  return <AuthenticatedWorkspace />;
}

export default function App() {
  return <AuthProvider><AppRoot /></AuthProvider>;
}
