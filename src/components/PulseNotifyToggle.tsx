import { useEffect, useRef, useState } from "react";
import { Bell, BellOff } from "lucide-react";
import {
  describePushError, disablePush, enablePush, pushAvailability, readPushEnvironment, sendTestPush, syncPush,
  type PushAvailability, type PushRegistrationLike,
} from "../lib/pushNotifications";
import { supabase } from "../lib/supabase";

const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined;
const SERVICE_WORKER_WAIT_MS = 8000;

/** The service worker that receives pushes, or null if it doesn't become ready in time. */
function readyRegistration(): Promise<PushRegistrationLike | null> {
  return Promise.race([
    navigator.serviceWorker.ready as Promise<PushRegistrationLike>,
    new Promise<null>((resolve) => window.setTimeout(() => resolve(null), SERVICE_WORKER_WAIT_MS)),
  ]);
}

type Status = "checking" | "off" | "on" | "no-worker";

/** Opt-in for hourly PulseCheck notifications on this browser. Hidden when the deployment has no VAPID key. */
export function PulseNotifyToggle() {
  const [availability, setAvailability] = useState<PushAvailability>(() => pushAvailability(readPushEnvironment(VAPID_PUBLIC_KEY)));
  const [status, setStatus] = useState<Status>("checking");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const registrationRef = useRef<PushRegistrationLike | null>(null);

  useEffect(() => {
    if (availability !== "available" || !supabase) return;
    let active = true;
    void (async () => {
      const registration = await readyRegistration();
      if (!active) return;
      registrationRef.current = registration;
      if (!registration) { setStatus("no-worker"); return; }
      try {
        const on = await syncPush(supabase!, registration, readPushEnvironment(VAPID_PUBLIC_KEY).permission);
        if (active) setStatus(on ? "on" : "off");
      } catch (failure) {
        if (active) { setStatus("off"); setError(describePushError(failure)); }
      }
    })();
    return () => { active = false; };
  }, [availability]);

  if (availability === "unconfigured") return null;

  const act = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNote(null);
    try { await work(); }
    catch (failure) { setError(describePushError(failure)); }
    finally { setBusy(false); }
  };

  const turnOn = () => act(async () => {
    const registration = registrationRef.current;
    if (!registration || !supabase || !VAPID_PUBLIC_KEY) return;
    const result = await enablePush(supabase, registration, Notification, VAPID_PUBLIC_KEY);
    if (result.ok) { setStatus("on"); setNote("Notifications are on. You'll hear when each hourly check-in opens."); return; }
    if (result.reason === "denied") setAvailability("blocked");
    else setNote("Notifications stay off. You can turn them on any time.");
  });

  const turnOff = () => act(async () => {
    const registration = registrationRef.current;
    if (!registration || !supabase) return;
    await disablePush(supabase, registration);
    setStatus("off");
    setNote("Notifications are off for this browser.");
  });

  const test = () => act(async () => {
    if (!supabase) return;
    const sent = await sendTestPush(supabase);
    setNote(sent > 0 ? "Test notification sent. It should arrive in a few seconds." : "No browser of yours is subscribed yet.");
  });

  let body;
  if (availability === "needs-install") body = <p className="small-muted">On iPhone or iPad, add GridReceipt to your Home Screen (Share, then Add to Home Screen) and open it from there to get check-in notifications.</p>;
  else if (availability === "unsupported") body = <p className="small-muted">This browser can't show check-in notifications.</p>;
  else if (availability === "blocked") body = <p className="small-muted">Notifications are blocked for GridReceipt. Allow them in your browser's site settings to get check-in reminders.</p>;
  else if (status === "checking") body = <p className="small-muted">Checking notifications…</p>;
  else if (status === "no-worker") body = <p className="small-muted">Notifications aren't ready in this browser yet. Reload the page and try again.</p>;
  else if (status === "on") body = <>
    <p className="small-muted">You'll get a notification when each hourly check-in opens, except overnight (10 pm to 7 am).</p>
    <div className="pulse-actions">
      <button type="button" className="outline-button" onClick={test} disabled={busy}>Send a test</button>
      <button type="button" className="text-button" onClick={turnOff} disabled={busy}><BellOff size={14} /> Turn off</button>
    </div>
  </>;
  else body = <>
    <p className="small-muted">Get a notification when each hourly check-in opens, even when GridReceipt is closed.</p>
    <div className="pulse-actions"><button type="button" className="outline-button" onClick={turnOn} disabled={busy}><Bell size={14} /> {busy ? "Turning on…" : "Notify me each hour"}</button></div>
  </>;

  return <div className="pulse-notify">
    <strong className="pulse-notify-title"><Bell size={14} /> Check-in notifications</strong>
    {body}
    {note && <p className="small-muted" role="status">{note}</p>}
    {error && <div className="auth-message auth-message--error" role="alert">{error}</div>}
  </div>;
}
