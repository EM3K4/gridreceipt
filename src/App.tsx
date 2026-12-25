import { useCallback, useEffect, useState } from "react";
import { AppShell } from "./components/AppShell";
import { AuthActivityPage, AuthDashboard, AuthMapPage, AuthProfilePage, QueryStatus } from "./components/AuthenticatedPages";
import { AuthLanding, AuthLoading, OnboardingPage, ProfileLoading } from "./components/AuthPages";
import { AuthProvider, useAuth } from "./components/AuthProvider";
import { DashboardPage } from "./components/DashboardPage";
import { DeleteExpenseDialog } from "./components/DeleteExpenseDialog";
import { DemoNotice } from "./components/DemoNotice";
import { ExpenseDialog } from "./components/ExpenseDialog";
import { ReportDialog } from "./components/ReportDialog";
import { RealReportDialog } from "./components/RealReportDialog";
import { RestoreOutageDialog } from "./components/RestoreOutageDialog";
import { ActivityPage, MapPage, ProfilePage } from "./components/SecondaryPages";
import { useDashboardData } from "./hooks/useDashboardData";
import type { ElectricityEvent, Expense } from "./lib/data";
import { areaLabel } from "./lib/data";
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
  // A tapped check-in notification asks a tab the service worker couldn't navigate to show the dashboard.
  useEffect(() => {
    const worker = typeof navigator !== "undefined" ? navigator.serviceWorker : undefined;
    if (!worker) return;
    const onMessage = (event: MessageEvent) => {
      if ((event.data as { type?: string } | null)?.type === "pulsecheck-open") navigate("home");
    };
    worker.addEventListener("message", onMessage);
    return () => worker.removeEventListener("message", onMessage);
  }, [navigate]);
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
  const { data, loading, error, refreshError, refresh } = useDashboardData(user!.id, profile!.account_type);
  const [activePage, setActivePage] = useProtectedPage();
  const [reportOpen, setReportOpen] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<ElectricityEvent | null>(null);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Expense | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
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

  const startRestore = (event: ElectricityEvent) => { setRestoreTarget(event); setRestoreOpen(true); };
  const startDeleteExpense = (expense: Expense) => { setDeleteTarget(expense); setDeleteOpen(true); };
  const restoreArea = restoreTarget ? data.areas.find((area) => area.id === restoreTarget.area_id) : undefined;
  const areasStatus = loading ? "loading" : error ? "error" : "ready";
  const pagesReady = !loading && !error;

  return <div className="app-root" data-theme={dark ? "dark" : "light"}>
    <AppShell activePage={activePage} onNavigate={setActivePage} onReport={() => setReportOpen(true)} dark={dark} onToggleTheme={toggleTheme} demoMode={false} profileName={profile!.display_name} profileSubtitle={profile!.account_type === "business" ? "Business account" : "Household account"} areaName="Your records" onSignOut={() => void handleSignOut()}>
      {signOutError && <div className="auth-message auth-message--error" role="alert">{signOutError}</div>}
      {refreshError && <div className="query-state query-state--error" role="alert"><strong>Couldn't refresh</strong><span>We couldn't refresh your records. Showing what was loaded earlier.</span><button className="outline-button" onClick={refresh}>Try again</button></div>}
      {activePage === "home" && <AuthDashboard profile={profile!} data={data} loading={loading} error={error} retry={refresh} onNavigate={setActivePage} onReport={() => setReportOpen(true)} onRestore={startRestore} onAddExpense={() => setExpenseOpen(true)} />}
      {activePage === "map" && <><QueryStatus loading={loading} error={error} retry={refresh} />{pagesReady && <AuthMapPage areas={data.areas} />}</>}
      {activePage === "activity" && <><QueryStatus loading={loading} error={error} retry={refresh} />{pagesReady && <AuthActivityPage data={data} onRestore={startRestore} onDeleteExpense={startDeleteExpense} />}</>}
      {activePage === "profile" && <AuthProfilePage profile={profile!} />}
    </AppShell>
    <RealReportDialog open={reportOpen} onClose={() => setReportOpen(false)} areas={data.areas} areasStatus={areasStatus} onRetryAreas={refresh} userId={user!.id} onCreated={refresh} />
    <RestoreOutageDialog open={restoreOpen} onClose={() => setRestoreOpen(false)} event={restoreTarget} areaName={restoreArea ? areaLabel(restoreArea) : "your area"} userId={user!.id} onRestored={refresh} />
    <ExpenseDialog open={expenseOpen} onClose={() => setExpenseOpen(false)} events={data.events} areas={data.areas} userId={user!.id} onCreated={refresh} />
    <DeleteExpenseDialog open={deleteOpen} onClose={() => setDeleteOpen(false)} expense={deleteTarget} userId={user!.id} onDeleted={refresh} />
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
