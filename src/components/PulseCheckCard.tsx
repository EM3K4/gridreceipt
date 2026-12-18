import { useCallback, useEffect, useMemo, useState } from "react";
import { CircleHelp, MapPin, Radio, ShieldCheck, Zap, ZapOff } from "lucide-react";
import type { Area } from "../lib/data";
import { areaLabel, reportableAreas } from "../lib/data";
import {
  PULSE_RESPONSE_LABELS, checkInState, describePulseError, fetchOwnResponse, fetchSavedAreas, joinCurrentCheckIn, minutesLeft,
  pickHomeAreaId, saveCheckInArea, submitPulseResponse, type PulseCheckIn, type PulseResponse, type PulseResponseValue,
} from "../lib/pulsecheck";
import { supabase } from "../lib/supabase";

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
  const [homeAreaId, setHomeAreaId] = useState<string | null>(null);
  const [pickedAreaId, setPickedAreaId] = useState("");
  const [checkIn, setCheckIn] = useState<PulseCheckIn | null>(null);
  const [response, setResponse] = useState<PulseResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const now = useMinuteClock();

  const join = useCallback(async (areaId: string) => {
    if (!supabase) throw new Error("Supabase is not configured.");
    const next = await joinCurrentCheckIn(supabase, areaId);
    setCheckIn(next);
    setResponse(next.assignment_status === "responded" ? await fetchOwnResponse(supabase, next.assignment_id) : null);
  }, []);

  useEffect(() => {
    let active = true;
    if (!supabase) { setPhase("error"); setError("Supabase is not configured."); return; }
    setPhase("loading");
    setError(null);
    void (async () => {
      let action: "save-area" | "join" = "save-area";
      try {
        const saved = await fetchSavedAreas(supabase!, userId);
        const areaId = pickHomeAreaId(saved);
        if (!active) return;
        setHomeAreaId(areaId);
        if (!areaId) { setPhase("choose-area"); return; }
        action = "join";
        await join(areaId);
        if (active) setPhase("ready");
      } catch (failure) {
        if (active) { setError(describePulseError(failure, action)); setPhase("error"); }
      }
    })();
    return () => { active = false; };
  }, [userId, join, revision]);

  const saveArea = async () => {
    if (!supabase || busy || !pickedAreaId) return;
    setBusy(true);
    setError(null);
    let action: "save-area" | "join" = "save-area";
    try {
      const saved = await saveCheckInArea(supabase, userId, pickedAreaId);
      setHomeAreaId(saved.area_id);
      action = "join";
      await join(saved.area_id);
      setPhase("ready");
    } catch (failure) {
      setError(describePulseError(failure, action));
    } finally {
      setBusy(false);
    }
  };

  const answer = async (value: PulseResponseValue) => {
    if (!supabase || !checkIn || busy || checkInState(checkIn, new Date()) !== "answerable") return;
    setBusy(true);
    setError(null);
    try {
      const saved = await submitPulseResponse(supabase, userId, checkIn.assignment_id, value, new Date());
      setResponse(saved);
      setCheckIn({ ...checkIn, assignment_status: "responded", responded_at: saved.submitted_at });
    } catch (failure) {
      setError(describePulseError(failure, "respond"));
    } finally {
      setBusy(false);
    }
  };

  const rejoin = async () => {
    if (!homeAreaId || busy) return;
    setBusy(true);
    setError(null);
    try { await join(homeAreaId); }
    catch (failure) { setError(describePulseError(failure, "join")); }
    finally { setBusy(false); }
  };

  const homeArea = areas.find((area) => area.id === homeAreaId);
  const state = checkIn ? checkInState(checkIn, now) : null;

  const areaPicker = <div className="pulse-area-picker">
    <label className="field-label" htmlFor="pulse-area">Your area</label>
    <div className="field-wrap"><MapPin size={16} /><select id="pulse-area" value={pickedAreaId} onChange={(event) => setPickedAreaId(event.target.value)} disabled={busy || !choices.length}><option value="" disabled>Select your area</option>{choices.map((area) => <option key={area.id} value={area.id}>{areaLabel(area)}</option>)}</select></div>
    <div className="pulse-actions"><button type="button" className="button-primary" onClick={() => void saveArea()} disabled={busy || !pickedAreaId}>{busy ? "Saving…" : "Save and check in"}</button>{homeAreaId && <button type="button" className="outline-button" onClick={() => setPhase("ready")} disabled={busy}>Cancel</button>}</div>
    <p className="small-muted">Only the area is saved, never your exact location.</p>
  </div>;

  return <section className="profile-card pulse-card" aria-labelledby="pulse-title">
    <div className="section-title-row"><div><h2 id="pulse-title">PulseCheck</h2><span className="section-subtitle">{homeArea ? areaLabel(homeArea) : "Hourly electricity check-in"}</span></div><Radio size={17} /></div>
    {error && <div className="auth-message auth-message--error" role="alert">{error}</div>}

    {phase === "loading" && <div className="query-state" role="status"><span className="query-spinner" /> Loading your check-in…</div>}
    {phase === "error" && <button type="button" className="outline-button" onClick={() => setRevision((current) => current + 1)}>Try again</button>}
    {phase === "choose-area" && <><p className="pulse-intro">Choose your area to get an hourly check-in: is the electricity on right now?</p>{areaPicker}</>}

    {phase === "ready" && checkIn && <>
      {state === "answerable" && <div className="pulse-question">
        <strong>Is electricity available where you are right now?</strong>
        <span className="small-muted">This check-in closes at {timeLabel(checkIn.expires_at)} · {minutesLeft(checkIn, now)} min left</span>
        <div className="pulse-actions">
          <button type="button" className="button-primary" onClick={() => void answer("electricity_available")} disabled={busy}><Zap size={15} /> {PULSE_RESPONSE_LABELS.electricity_available}</button>
          <button type="button" className="button-primary pulse-answer--off" onClick={() => void answer("no_electricity")} disabled={busy}><ZapOff size={15} /> {PULSE_RESPONSE_LABELS.no_electricity}</button>
          <button type="button" className="outline-button" onClick={() => void answer("unsure")} disabled={busy}>{PULSE_RESPONSE_LABELS.unsure}</button>
        </div>
      </div>}
      {state === "answered" && <div className="pulse-answered" role="status">
        <ShieldCheck size={16} />
        <span>{response ? <>You answered <strong>{PULSE_RESPONSE_LABELS[response.response_value]}</strong> at {timeLabel(response.observed_at)}.</> : "You've answered this check-in."} The next check-in opens at {timeLabel(checkIn.expires_at)}.</span>
      </div>}
      {(state === "expired" || state === "unavailable") && <div className="pulse-question">
        <span>{state === "expired" ? "That check-in has closed." : "This check-in isn't open."}</span>
        <div className="pulse-actions"><button type="button" className="button-primary" onClick={() => void rejoin()} disabled={busy}>{busy ? "Checking…" : "Check in for this hour"}</button></div>
      </div>}
      <button type="button" className="text-button record-action" onClick={() => { setPickedAreaId(homeAreaId ?? ""); setPhase("choose-area"); }} disabled={busy}>Change area</button>
    </>}

    <div className="area-reference-note"><CircleHelp size={15} /><span>Your answers are private to your account. A check-in is a snapshot of one moment, not a continuous supply reading.</span></div>
  </section>;
}
