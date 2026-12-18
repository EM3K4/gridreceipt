import { useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useDialogFocus } from "../hooks/useDialogFocus";
import { ArrowLeft, ArrowRight, Check, CircleHelp, Clock3, MapPin, X, Zap } from "lucide-react";

interface ReportDialogProps {
  open: boolean;
  onClose: () => void;
}

function localDateTimeValue() {
  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  return now.toISOString().slice(0, 16);
}

export function ReportDialog({ open, onClose }: ReportDialogProps) {
  const [startedAt, setStartedAt] = useState(localDateTimeValue);
  const [location, setLocation] = useState("Ikeja, Lagos · demonstration area");
  const [details, setDetails] = useState("");
  const [review, setReview] = useState(false);

  const close = () => {
    setReview(false);
    setDetails("");
    onClose();
  };

  const dialogRef = useRef<HTMLElement>(null);
  useDialogFocus(open, dialogRef, close);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setReview(true);
  };

  return (
    <AnimatePresence>
      {open && <motion.div className="dialog-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
        <motion.section ref={dialogRef} className="report-dialog" role="dialog" aria-modal="true" aria-labelledby="report-title" initial={{ opacity: 0, y: 18, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12, scale: 0.98 }} transition={{ duration: 0.2 }}>
          <div className="report-dialog__top"><span className="report-dialog__icon"><Zap size={19} fill="currentColor" /></span><button className="icon-button" onClick={close} aria-label="Close report form"><X size={19} /></button></div>
          {!review ? <>
            <div className="eyebrow"><span className="eyebrow-line" /> COMMUNITY CONTRIBUTION</div>
            <h2 id="report-title">Report an outage</h2>
            <p className="report-dialog__intro">A clear report helps build the area record. This preview will not send or save anything.</p>
            <form onSubmit={handleSubmit}>
              <label className="field-label" htmlFor="report-location">Area</label>
              <div className="field-wrap"><MapPin size={16} /><input id="report-location" value={location} onChange={(event) => setLocation(event.target.value)} required /></div>
              <label className="field-label" htmlFor="report-start">When did it start?</label>
              <div className="field-wrap"><Clock3 size={16} /><input id="report-start" type="datetime-local" value={startedAt} onChange={(event) => setStartedAt(event.target.value)} required /></div>
              <label className="field-label" htmlFor="report-details">Anything else to add? <span>Optional</span></label>
              <textarea id="report-details" value={details} onChange={(event) => setDetails(event.target.value)} placeholder="Share helpful context. Please avoid names or private details." rows={3} maxLength={400} />
              <div className="report-privacy"><CircleHelp size={14} /><span>Precise home locations are never shown on public maps.</span></div>
              <button className="button-primary report-submit" type="submit">Review demonstration <ArrowRight size={16} /></button>
            </form>
            <p className="report-dialog__fine">DEMONSTRATION ONLY · Nothing will be submitted or stored.</p>
          </> : <div className="report-review">
            <div className="review-check"><Check size={23} /></div>
            <div className="eyebrow"><span className="eyebrow-line" /> PREVIEW COMPLETE</div>
            <h2 id="report-title">Your report is ready to review.</h2>
            <p className="report-dialog__intro">This is a local preview only. GridReceipt is not connected to an account or report service yet.</p>
            <div className="review-summary"><span><MapPin size={15} /> Area</span><strong>{location}</strong><span><Clock3 size={15} /> Outage began</span><strong>{startedAt ? new Date(startedAt).toLocaleString() : "Not set"}</strong>{details && <><span>Context</span><strong>{details}</strong></>}</div>
            <div className="preview-warning">Nothing has been saved or sent.</div>
            <div className="review-actions"><button className="outline-button" onClick={() => setReview(false)}><ArrowLeft size={15} /> Edit</button><button className="button-primary" onClick={close}>Done <Check size={15} /></button></div>
          </div>}
        </motion.section>
      </motion.div>}
    </AnimatePresence>
  );
}
