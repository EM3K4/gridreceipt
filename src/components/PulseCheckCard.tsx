import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CircleHelp, MapPin, Radio, ShieldCheck, Zap, ZapOff } from "lucide-react";
import type { Area } from "../lib/data";
import { areaLabel, reportableAreas } from "../lib/data";
import {
  PULSE_RESPONSE_LABELS, checkInState, clockOffsetMs, describePulseError, fetchOwnResponse, fetchSavedAreas, joinCurrentCheckIn, minutesLeft,
  observedAtFor, pickHomeLocation, saveCheckInArea, submitPulseResponse, type PulseCheckIn, type PulseResponse, type PulseResponseValue, type SavedArea,
} from "../lib/pulsecheck";
import { supabase } from "../lib/supabase";
import { PulseNotifyToggle } from "./PulseNotifyToggle";

type Phase = "loading" | "choose-area" | "ready" | "error";

function timeLabel(value: string) {
  return new Intl.DateTimeFormat(undefined, { timeStyle: "short" }).format(new Date(value));
}

/** Re-renders periodically so the window countdown and expiry stay current. */
function useMinuteClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/**
 * The PulseCheck check-in for the person's saved area. Answers are private to the person; this
 * card never reads anyone else's responses.
 */
export function PulseCheckCard({ userId, areas }: { userId: string; areas: Area[] }) {
  const choices = useMemo(() => reportableAreas(areas), [areas]);
  const [phase, setPhase] = useState<Phase>("loading");
  const [home, setHome] = useState<SavedArea | null>(null);
  const [pickedAreaId, setPickedAreaId] = useState("");
  const [checkIn, setCheckIn] = useState<PulseCheckIn | null>(null);
  const [response, setResponse] = useState<PulseResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const deviceNow = useMinuteClock();
  // How far the database clock is ahead of this device; measured on every check-in.
  const offsetRef = useRef(0);
  // Only the latest load or join may update the card, so a slow earlier request can't overwrite a newer area.
  const requestRef = useRef(0);
  // Blocks a second action (double click) before the disabled state has rendered.
  const inFlightRef = useRef(false);

  const join = useCallback(async (areaId: string, request: number) => {
    if (!supabase) throw new Error("Supabase is not configured.");
    const next = await joinCurrentCheckIn(supabase, areaId);
    const offset = clockOffsetMs(next.server_time, new Date());
    const ownResponse = next.assignment_status === "responded" ? await fetchOwnResponse(supabase, next.assignment_id) : null;
    if (request !== requestRef.current) return false;
    offsetRef.current = offset;
    setCheckIn(next);
    setResponse(ownResponse);
    return true;
  }, []);

  useEffect(() => {
    const request = ++requestRef.current;
    if (!supabase) { setPhase("error"); setError("Supabase is not configured."); return; }
    setPhase("loading");
    setError(null);
    void (async () => {
      let action: "save-area" | "join" = "save-area";
      try {
        const location = pickHomeLocation(await fetchSavedAreas(supabase!, userId));
        if (request !== requestRef.current) return;
        setHome(location);
        if (!location) { setPhase("choose-area"); return; }
        action = "join";
        if (await join(location.area_id, request)) setPhase("ready");
      } catch (failure) {
        if (request === requestRef.current) { setError(describePulseError(failure, action)); setPhase("error"); }
      }
    })();
    return () => { requestRef.current += 1; };
  }, [userId, join, revision]);

  // Tapping a check-in notification while the dashboard is open reloads the check-in here.
  useEffect(() => {
    const worker = typeof navigator !== "undefined" ? navigator.serviceWorker : undefined;
    if (!worker) return;
    const onMessage = (event: MessageEvent) => {
      if ((event.data as { type?: string } | null)?.type === "pulsecheck-open" && !inFlightRef.current) setRevision((current) => current + 1);
    };
    worker.addEventListener("message", onMessage);
    return () => worker.removeEventListener("message", onMessage);
  }, []);

  /** Runs one action at a time, and turns a failure into a message. */
  const run = async (action: "save-area" | "join" | "respond", work: (request: number) => Promise<void>) => {
    if (!supabase || inFlightRef.current) return;
    inFlightRef.current = true;
    setBusy(true);
    setError(null);
    const request = ++requestRef.current;
    try { await work(request); }
    catch (failure) { if (request === requestRef.current) setError(describePulseError(failure, action)); }
    finally { inFlightRef.current = false; setBusy(false); }
  };

  const saveArea = () => {
    if (!pickedAreaId) return;
    void run("save-area", async (request) => {
      const saved = await saveCheckInArea(supabase!, userId, pickedAreaId, home);
      if (request !== requestRef.current) return;
      setHome(saved);
      // The previous area's check-in no longer applies, even if joining the new one fails.
      setCheckIn(null);
      setResponse(null);
      try {
        if (await join(saved.area_id, request)) setPhase("ready");
      } catch (failure) {
        if (request === requestRef.current) { setError(describePulseError(failure, "join")); setPhase("ready"); }
      }
    });
  };

  const answer = (value: PulseResponseValue) => {
    if (!checkIn) return;
    const target = checkIn;
    const deviceTime = new Date();
    if (checkInState(target, new Date(deviceTime.getTime() + offsetRef.current)) !== "answerable") return;
    void run("respond", async (request) => {
      const saved = await submitPulseResponse(supabase!, userId, target.assignment_id, value, observedAtFor(target, deviceTime, offsetRef.current));
      if (request !== requestRef.current) return;
      setResponse(saved);
      setCheckIn({ ...target, assignment_status: "responded", responded_at: saved.submitted_at });
    });
  };

  const rejoin = () => {
    if (!home) return;
    void run("join", async (request) => { await join(home.area_id, request); });
  };

  const homeArea = home ? areas.find((area) => area.id === home.area_id) : undefined;
  const now = new Date(deviceNow.getTime() + offsetRef.current);
  const state = checkIn ? checkInState(checkIn, now) : null;

  const areaPicker = <div className="pulse-area-picker">
    <label className="field-label" htmlFor="pulse-area">Your area</label>
    <div className="field-wrap"><MapPin size={16} /><select id="pulse-area" value={pickedAreaId} onChange={(event) => setPickedAreaId(event.target.value)} disabled={busy || !choices.length}><option value="" disabled>Select your area</option>{choices.map((area) => <option key={area.id} value={area.id}>{areaLabel(area)}</option>)}</select></div>
    <div className="pulse-actions"><button type="button" className="button-primary" onClick={saveArea} disabled={busy || !pickedAreaId}>{busy ? "Saving…" : "Save and check in"}</button>{home && <button type="button" className="outline-button" onClick={() => { setError(null); setPhase("ready"); }} disabled={busy}>Cancel</button>}</div>
    <p className="small-muted">Only the area is saved, never your exact location.</p>
  </div>;

  return <section className="profile-card pulse-card" aria-labelledby="pulse-title">
    <div className="section-title-row"><div><h2 id="pulse-title">PulseCheck</h2><span className="section-subtitle">{homeArea ? areaLabel(homeArea) : "Hourly electricity check-in"}</span></div><Radio size={17} /></div>
    {error && <div className="auth-message auth-message--error" role="alert">{error}</div>}

    {phase === "loading" && <div className="query-state" role="status"><span className="query-spinner" /> Loading your check-in…</div>}
    {phase === "error" && <button type="button" className="outline-button" onClick={() => setRevision((current) => current + 1)}>Try again</button>}
    {phase === "choose-area" && <><p className="pulse-intro">Choose your area to get an hourly check-in: is the electricity on right now?</p>{areaPicker}</>}

    {phase === "ready" && <>
      {checkIn && state === "answerable" && <div className="pulse-question">
        <strong>Is electricity available where you are right now?</strong>
        <span className="small-muted">This check-in closes at {timeLabel(checkIn.expires_at)} · {minutesLeft(checkIn, now)} min left</span>
        <div className="pulse-actions">
          <button type="button" className="button-primary" onClick={() => answer("electricity_available")} disabled={busy}><Zap size={15} /> {PULSE_RESPONSE_LABELS.electricity_available}</button>
          <button type="button" className="button-primary pulse-answer--off" onClick={() => answer("no_electricity")} disabled={busy}><ZapOff size={15} /> {PULSE_RESPONSE_LABELS.no_electricity}</button>
          <button type="button" className="outline-button" onClick={() => answer("unsure")} disabled={busy}>{PULSE_RESPONSE_LABELS.unsure}</button>
        </div>
      </div>}
      {checkIn && state === "answered" && <div className="pulse-answered" role="status">
        <ShieldCheck size={16} />
        <span>{response ? <>You answered <strong>{PULSE_RESPONSE_LABELS[response.response_value]}</strong> at {timeLabel(response.observed_at)}.</> : "You've answered this check-in."} The next check-in opens at {timeLabel(checkIn.expires_at)}.</span>
      </div>}
      {(!checkIn || state === "expired" || state === "unavailable") && <div className="pulse-question">
        <span>{!checkIn ? "No check-in is loaded for your area." : state === "expired" ? "That check-in has closed." : "This check-in isn't open."}</span>
        <div className="pulse-actions"><button type="button" className="button-primary" onClick={rejoin} disabled={busy || !home}>{busy ? "Checking…" : "Check in for this hour"}</button></div>
      </div>}
      <button type="button" className="text-button record-action" onClick={() => { setError(null); setPickedAreaId(home?.area_id ?? ""); setPhase("choose-area"); }} disabled={busy}>Change area</button>
      {home && <PulseNotifyToggle />}
    </>}

    <div className="area-reference-note"><CircleHelp size={15} /><span>Your answers are private to your account. A check-in is a snapshot of one moment, not a continuous supply reading.</span></div>
  </section>;
}
