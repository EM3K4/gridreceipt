import { useEffect, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Check, CircleHelp, Clock3, MapPin, X, Zap } from "lucide-react";
import type { ElectricityEvent } from "../lib/data";
import { OutageNotRestorableError, restoreOutage } from "../lib/data";
import { describeOutageError, formatDuration, toDateTimeLocalValue, validateRestoration } from "../lib/outageReport";
import { useDialogFocus } from "../hooks/useDialogFocus";
import { shouldResetReportForm } from "../lib/reportForm";
import { supabase } from "../lib/supabase";

const nowValue = () => toDateTimeLocalValue(new Date());

/** Marks an existing outage as restored by setting its restoration time. It never creates a new report. */
export function RestoreOutageDialog({ open, onClose, event, areaName, userId, onRestored }: { open: boolean; onClose: () => void; event: ElectricityEvent | null; areaName: string; userId: string; onRestored: () => void }) {
  const [restoredAt, setRestoredAt] = useState(nowValue);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Captured at submit time so the confirmation does not change when the dashboard refreshes.
  const [saved, setSaved] = useState<{ restoredAtLabel: string; duration: string } | null>(null);
  const wasOpen = useRef(false);
  const dialogRef = useRef<HTMLElement>(null);

  // Reset only when the dialog opens, never when the dashboard data refreshes behind it.
  useEffect(() => {
    const reset = shouldResetReportForm(wasOpen.current, open);
    wasOpen.current = open;
    if (!reset) return;
    setRestoredAt(nowValue());
    setError("");
    setSaved(null);
  }, [open]);

  const close = () => {
    if (!busy) onClose();
  };

  useDialogFocus(open && Boolean(event), dialogRef, close);

  const submit = async (submitEvent: FormEvent<HTMLFormElement>) => {
    submitEvent.preventDefault();
    if (!supabase) { setError("Supabase is not configured."); return; }
    if (!event) return;
    const checked = validateRestoration(event, restoredAt, new Date());
    if (!checked.ok) { setError(checked.message); return; }
    setBusy(true);
    setError("");
    try {
      const updated = await restoreOutage(supabase, userId, event.id, checked.value.restoredAt);
      setSaved({ restoredAtLabel: new Date(updated.restored_at ?? checked.value.restoredAt).toLocaleString(), duration: formatDuration(updated.started_at, updated.restored_at ?? checked.value.restoredAt) });
      onRestored();
    } catch (failure) {
      setError(describeOutageError(failure, "restore"));
      // A stale report (already restored elsewhere, or removed) is refreshed so the list is accurate.
      if (failure instanceof OutageNotRestorableError) onRestored();
    } finally {
      setBusy(false);
    }
  };

  return <AnimatePresence>{open && event && <motion.div className="dialog-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(mouseEvent) => { if (mouseEvent.target === mouseEvent.currentTarget) close(); }}>
    <motion.section ref={dialogRef} className="report-dialog real-report-dialog" role="dialog" aria-modal="true" aria-labelledby="restore-outage-title" initial={{ opacity: 0, y: 18, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12, scale: .98 }} transition={{ duration: .2 }}>
      <div className="report-dialog__top"><span className="report-dialog__icon"><Zap size={19} fill="currentColor" /></span><button className="icon-button" onClick={close} aria-label="Close restoration form"><X size={19} /></button></div>
      {!saved ? <>
        <div className="eyebrow"><span className="eyebrow-line" /> UPDATE YOUR REPORT</div><h2 id="restore-outage-title">Mark power as restored</h2>
        <p className="report-dialog__intro">This updates your existing report. It does not create a new one.</p>
        {error && <div className="auth-message auth-message--error" role="alert">{error}</div>}
        <div className="review-summary"><span><MapPin size={15} /> Area</span><strong>{areaName}</strong><span><Clock3 size={15} /> Outage began</span><strong>{new Date(event.started_at).toLocaleString()}</strong></div>
        <form onSubmit={submit}>
          <label className="field-label" htmlFor="restore-outage-time">When was power restored?</label>
          <div className="field-wrap"><Clock3 size={16} /><input id="restore-outage-time" type="datetime-local" value={restoredAt} min={toDateTimeLocalValue(new Date(event.started_at))} max={nowValue()} onChange={(changeEvent) => setRestoredAt(changeEvent.target.value)} required disabled={busy} /></div>
          <div className="report-privacy"><CircleHelp size={14} /><span>Only you can see this record. The time must be after the outage started and not in the future.</span></div>
          <button className="button-primary report-submit" type="submit" disabled={busy}>{busy ? "Saving…" : "Record restoration"}<ArrowRight size={16} /></button>
        </form>
      </> : <div className="report-review"><div className="review-check"><Check size={23} /></div><div className="eyebrow"><span className="eyebrow-line" /> RESTORATION RECORDED</div><h2 id="restore-outage-title">Your report is updated.</h2><p className="report-dialog__intro">The outage in your report is now marked as restored.</p><div className="review-summary"><span><MapPin size={15} /> Area</span><strong>{areaName}</strong><span><Clock3 size={15} /> Power restored</span><strong>{saved.restoredAtLabel}</strong>{saved.duration && <><span><Clock3 size={15} /> Outage lasted</span><strong>{saved.duration}</strong></>}</div><div className="review-actions"><button className="button-primary" onClick={close}>Done <Check size={15} /></button></div></div>}
    </motion.section>
  </motion.div>}</AnimatePresence>;
}
