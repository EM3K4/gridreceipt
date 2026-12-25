import { useEffect, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Check, CircleHelp, Clock3, Fuel, Wallet, X, Zap } from "lucide-react";
import type { Area, ElectricityEvent } from "../lib/data";
import { areaLabel, createExpense, formatCurrencyAmount } from "../lib/data";
import { DEFAULT_CURRENCY, EXPENSE_CATEGORIES, EXPENSE_CURRENCIES, EXPENSE_NOTE_MAX_LENGTH, describeExpenseError, expenseCategoryLabel, validateExpense } from "../lib/expenseReport";
import { isRequestTimeout } from "../lib/fetchTimeout";
import { toDateTimeLocalValue } from "../lib/outageReport";
import { useDialogFocus } from "../hooks/useDialogFocus";
import { shouldResetReportForm } from "../lib/reportForm";
import { supabase } from "../lib/supabase";

const nowValue = () => toDateTimeLocalValue(new Date());

/** Records one of the person's own energy expenses, optionally linked to one of their outages. */
export function ExpenseDialog({ open, onClose, events, areas, userId, onCreated }: { open: boolean; onClose: () => void; events: ElectricityEvent[]; areas: Area[]; userId: string; onCreated: () => void }) {
  const [category, setCategory] = useState("");
  const [amount, setAmount] = useState("");
  const [currencyCode, setCurrencyCode] = useState(DEFAULT_CURRENCY);
  const [occurredAt, setOccurredAt] = useState(nowValue);
  const [eventId, setEventId] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Captured at submit time so the confirmation does not change when the dashboard refreshes.
  const [saved, setSaved] = useState<{ category: string; amount: string; occurredAt: string } | null>(null);
  const wasOpen = useRef(false);
  const dialogRef = useRef<HTMLElement>(null);

  // Reset only when the dialog opens, never when the dashboard data refreshes behind it.
  useEffect(() => {
    const reset = shouldResetReportForm(wasOpen.current, open);
    wasOpen.current = open;
    if (!reset) return;
    setCategory("");
    setAmount("");
    setCurrencyCode(DEFAULT_CURRENCY);
    setOccurredAt(nowValue());
    setEventId("");
    setDescription("");
    setError("");
    setSaved(null);
  }, [open]);

  const close = () => {
    if (!busy) onClose();
  };

  useDialogFocus(open, dialogRef, close);

  const eventLabel = (event: ElectricityEvent) => {
    const area = areas.find((item) => item.id === event.area_id);
    return `${new Date(event.started_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} · ${area ? area.neighborhood_name ?? area.locality : "Area no longer available"}`;
  };

  const submit = async (submitEvent: FormEvent<HTMLFormElement>) => {
    submitEvent.preventDefault();
    if (!supabase) { setError("Supabase is not configured."); return; }
    const checked = validateExpense({ category, amount, currencyCode, occurredAt, electricityEventId: eventId, description }, events, new Date());
    if (!checked.ok) { setError(checked.message); return; }
    setBusy(true);
    setError("");
    try {
      const expense = await createExpense(supabase, userId, checked.value);
      setSaved({ category: expenseCategoryLabel(expense.category), amount: formatCurrencyAmount(Number(expense.amount), expense.currency_code), occurredAt: new Date(expense.occurred_at).toLocaleString() });
      onCreated();
    } catch (failure) {
      setError(describeExpenseError(failure, "save"));
      // It may have been saved anyway. Reload so Activity, where the message sends people, is current.
      if (isRequestTimeout(failure)) onCreated();
    } finally {
      setBusy(false);
    }
  };

  const linkedEvent = events.find((event) => event.id === eventId);
  const linkedArea = linkedEvent ? areas.find((area) => area.id === linkedEvent.area_id) : undefined;

  return <AnimatePresence>{open && <motion.div className="dialog-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(mouseEvent) => { if (mouseEvent.target === mouseEvent.currentTarget) close(); }}>
    <motion.section ref={dialogRef} className="report-dialog real-report-dialog" role="dialog" aria-modal="true" aria-labelledby="expense-title" initial={{ opacity: 0, y: 18, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12, scale: .98 }} transition={{ duration: .2 }}>
      <div className="report-dialog__top"><span className="report-dialog__icon"><Fuel size={19} /></span><button className="icon-button" onClick={close} aria-label="Close expense form"><X size={19} /></button></div>
      {!saved ? <>
        <div className="eyebrow"><span className="eyebrow-line" /> PRIVATE EXPENSE</div><h2 id="expense-title">Add an energy expense</h2>
        <p className="report-dialog__intro">Record what you spent on power, such as generator fuel or repairs.</p>
        <form onSubmit={submit} noValidate>
          <label className="field-label" htmlFor="expense-category">What was it for?</label>
          <div className="field-wrap"><Fuel size={16} /><select id="expense-category" value={category} onChange={(event) => setCategory(event.target.value)} required disabled={busy}><option value="" disabled>Select a category</option>{EXPENSE_CATEGORIES.map((item) => <option value={item.value} key={item.value}>{item.label}</option>)}</select></div>
          <div className="expense-amount-row">
            <div><label className="field-label" htmlFor="expense-amount">Amount</label>
              <div className="field-wrap"><Wallet size={16} /><input id="expense-amount" type="text" inputMode="decimal" autoComplete="off" value={amount} maxLength={20} placeholder="12,500" onChange={(event) => setAmount(event.target.value)} required disabled={busy} /></div></div>
            <div><label className="field-label" htmlFor="expense-currency">Currency</label>
              <div className="field-wrap"><select id="expense-currency" value={currencyCode} onChange={(event) => setCurrencyCode(event.target.value)} disabled={busy}>{EXPENSE_CURRENCIES.map((code) => <option value={code} key={code}>{code}</option>)}</select></div></div>
          </div>
          <label className="field-label" htmlFor="expense-time">When did you pay?</label>
          <div className="field-wrap"><Clock3 size={16} /><input id="expense-time" type="datetime-local" value={occurredAt} max={nowValue()} onChange={(event) => setOccurredAt(event.target.value)} required disabled={busy} /></div>
          {events.length > 0 && <>
            <label className="field-label" htmlFor="expense-outage">Related outage <span>Optional</span></label>
            <div className="field-wrap"><Zap size={16} /><select id="expense-outage" value={eventId} onChange={(event) => setEventId(event.target.value)} disabled={busy}><option value="">Not linked to an outage</option>{events.map((event) => <option value={event.id} key={event.id}>{eventLabel(event)}</option>)}</select></div>
            {linkedArea && <p className="expense-linked-area">{areaLabel(linkedArea)}</p>}
          </>}
          <label className="field-label" htmlFor="expense-note">Note <span>Optional</span></label>
          <textarea id="expense-note" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="For example, 10 litres of petrol." rows={2} maxLength={EXPENSE_NOTE_MAX_LENGTH} disabled={busy} />
          <div className="report-privacy"><CircleHelp size={14} /><span>Only you can see this record. Different currencies are never added together.</span></div>
          {error && <div className="auth-message auth-message--error" role="alert">{error}</div>}
          <button className="button-primary report-submit" type="submit" disabled={busy}>{busy ? "Saving expense…" : "Save expense"}<ArrowRight size={16} /></button>
        </form>
      </> : <div className="report-review"><div className="review-check"><Check size={23} /></div><div className="eyebrow"><span className="eyebrow-line" /> EXPENSE SAVED</div><h2 id="expense-title">Your expense is saved.</h2><p className="report-dialog__intro">You can see it, or delete it, on your Activity page.</p><div className="review-summary"><span><Fuel size={15} /> Category</span><strong>{saved.category}</strong><span><Wallet size={15} /> Amount</span><strong>{saved.amount}</strong><span><Clock3 size={15} /> Paid</span><strong>{saved.occurredAt}</strong></div><div className="review-actions"><button className="button-primary" onClick={close}>Done <Check size={15} /></button></div></div>}
    </motion.section>
  </motion.div>}</AnimatePresence>;
}
