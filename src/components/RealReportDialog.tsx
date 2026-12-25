import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Check, CircleHelp, Clock3, MapPin, X, Zap } from "lucide-react";
import type { Area } from "../lib/data";
import { areaLabel, createOutageReport, reportableAreas } from "../lib/data";
import { isRequestTimeout } from "../lib/fetchTimeout";
import { DESCRIPTION_MAX_LENGTH, describeOutageError, toDateTimeLocalValue, validateOutageReport } from "../lib/outageReport";
import { useDialogFocus } from "../hooks/useDialogFocus";
import { resolveReportAreaId, shouldResetReportForm } from "../lib/reportForm";
import { supabase } from "../lib/supabase";

const localDateTimeValue = () => toDateTimeLocalValue(new Date());

export type AreasStatus = "loading" | "error" | "ready";

export function RealReportDialog({ open, onClose, areas: allAreas, areasStatus, onRetryAreas, userId, onCreated }: { open: boolean; onClose: () => void; areas: Area[]; areasStatus: AreasStatus; onRetryAreas: () => void; userId: string; onCreated: () => void }) {
  const [selectedAreaId, setSelectedAreaId] = useState("");
  const [startedAt, setStartedAt] = useState(localDateTimeValue);
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // What the confirmation shows, captured at submit time so it does not depend on later changes to `areas`.
  const [saved, setSaved] = useState<{ areaLabel: string; startedAtLabel: string } | null>(null);
  const wasOpen = useRef(false);
  const dialogRef = useRef<HTMLElement>(null);
  // The broad parent area (for example the state) is not a reportable locality.
  const areas = useMemo(() => reportableAreas(allAreas), [allAreas]);
  const areaId = resolveReportAreaId(selectedAreaId, areas);

  // Reset only when the dialog opens. A dashboard refresh after a successful save hands this
  // component a new `areas` array; that must not reset the form or clear the confirmation.
  useEffect(() => {
    const reset = shouldResetReportForm(wasOpen.current, open);
    wasOpen.current = open;
    if (!reset) return;
    setSelectedAreaId("");
    setStartedAt(localDateTimeValue());
    setDescription("");
    setError("");
    setSaved(null);
  }, [open]);

  const close = () => {
    if (!busy) onClose();
  };

  useDialogFocus(open, dialogRef, close);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supabase) { setError("Supabase is not configured."); return; }
    const checked = validateOutageReport({ areaId, startedAt, description }, areas, new Date());
    if (!checked.ok) { setError(checked.message); return; }
    setBusy(true);
    setError("");
    try {
      await createOutageReport(supabase, userId, checked.value);
      const chosenArea = areas.find((area) => area.id === checked.value.areaId);
      setSaved({ areaLabel: chosenArea ? areaLabel(chosenArea) : "Selected area", startedAtLabel: new Date(checked.value.startedAt).toLocaleString() });
      onCreated();
    } catch (failure) {
      setError(describeOutageError(failure, "report"));
      // It may have been saved anyway. Reload so Activity, where the message sends people, is current.
      if (isRequestTimeout(failure)) onCreated();
    } finally {
      setBusy(false);
    }
  };

  return <AnimatePresence>{open && <motion.div className="dialog-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
    <motion.section ref={dialogRef} className="report-dialog real-report-dialog" role="dialog" aria-modal="true" aria-labelledby="real-report-title" initial={{ opacity: 0, y: 18, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12, scale: .98 }} transition={{ duration: .2 }}>
      <div className="report-dialog__top"><span className="report-dialog__icon"><Zap size={19} fill="currentColor" /></span><button className="icon-button" onClick={close} aria-label="Close report form"><X size={19} /></button></div>
      {!saved ? <>
        <div className="eyebrow"><span className="eyebrow-line" /> PRIVATE COMMUNITY REPORT</div><h2 id="real-report-title">Report an outage</h2>
        <p className="report-dialog__intro">This report will be saved to your account under the database's row-level access policy.</p>
        {error && <div className="auth-message auth-message--error" role="alert">{error}</div>}
        {areasStatus === "loading" && <div className="auth-message auth-message--info" role="status">Loading the list of areas…</div>}
        {areasStatus === "error" && <div className="auth-message auth-message--error" role="alert">We couldn't load the list of areas, so a report can't be submitted yet. <button type="button" className="text-button" onClick={onRetryAreas}>Try again</button></div>}
        {areasStatus === "ready" && areas.length === 0 && <div className="auth-message auth-message--info" role="status">No areas are configured yet, so a report cannot be submitted. Please try again when area references are available.</div>}
        <form onSubmit={submit}>
          <label className="field-label" htmlFor="real-report-area">Area</label>
          <div className="field-wrap"><MapPin size={16} /><select id="real-report-area" value={areaId} onChange={(event) => setSelectedAreaId(event.target.value)} required disabled={!areas.length || busy}><option value="" disabled>Select an area</option>{areas.map((area) => <option value={area.id} key={area.id}>{areaLabel(area)}</option>)}</select></div>
          <label className="field-label" htmlFor="real-report-start">When did it start?</label>
          <div className="field-wrap"><Clock3 size={16} /><input id="real-report-start" type="datetime-local" value={startedAt} max={localDateTimeValue()} onChange={(event) => setStartedAt(event.target.value)} required disabled={busy} /></div>
          <label className="field-label" htmlFor="real-report-description">Description <span>Optional</span></label>
          <textarea id="real-report-description" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Add helpful context without names or private details." rows={3} maxLength={DESCRIPTION_MAX_LENGTH} disabled={busy} />
          <div className="report-privacy"><CircleHelp size={14} /><span>Submitted time is recorded separately. Private coordinates are not collected or displayed.</span></div>
          <button className="button-primary report-submit" type="submit" disabled={busy || areasStatus !== "ready" || !areas.length}>{busy ? "Saving report…" : "Save outage report"}<ArrowRight size={16} /></button>
        </form>
      </> : <div className="report-review"><div className="review-check"><Check size={23} /></div><div className="eyebrow"><span className="eyebrow-line" /> REPORT SAVED</div><h2 id="real-report-title">Your outage report is saved.</h2><p className="report-dialog__intro">It is available only through your signed-in account and remains editable according to the database policies.</p><div className="review-summary"><span><MapPin size={15} /> Area</span><strong>{saved.areaLabel}</strong><span><Clock3 size={15} /> Outage began</span><strong>{saved.startedAtLabel}</strong></div><div className="review-actions"><button className="button-primary" onClick={close}>Done <Check size={15} /></button></div></div>}
    </motion.section>
  </motion.div>}</AnimatePresence>;
}
