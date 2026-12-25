import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Clock3, Fuel, Trash2, Wallet, X } from "lucide-react";
import type { Expense } from "../lib/data";
import { ExpenseNotFoundError, deleteExpense, formatCurrencyAmount } from "../lib/data";
import { describeExpenseError, expenseCategoryLabel } from "../lib/expenseReport";
import { isRequestTimeout } from "../lib/fetchTimeout";
import { useDialogFocus } from "../hooks/useDialogFocus";
import { supabase } from "../lib/supabase";

/** Asks before permanently deleting one of the person's own expenses. */
export function DeleteExpenseDialog({ open, onClose, expense, userId, onDeleted }: { open: boolean; onClose: () => void; expense: Expense | null; userId: string; onDeleted: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Set when the expense turned out to be gone already, so there is nothing left to delete.
  const [gone, setGone] = useState(false);
  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    setError("");
    setGone(false);
  }, [open]);

  const close = () => {
    if (!busy) onClose();
  };

  useDialogFocus(open && Boolean(expense), dialogRef, close);

  const confirm = async () => {
    if (!supabase) { setError("Supabase is not configured."); return; }
    if (!expense) return;
    setBusy(true);
    setError("");
    try {
      await deleteExpense(supabase, userId, expense.id);
      onDeleted();
      onClose();
    } catch (failure) {
      setError(describeExpenseError(failure, "delete"));
      // Already deleted elsewhere: refresh so the list is accurate.
      if (failure instanceof ExpenseNotFoundError) { setGone(true); onDeleted(); }
      // It may have been deleted anyway, so show the current list.
      if (isRequestTimeout(failure)) onDeleted();
    } finally {
      setBusy(false);
    }
  };

  return <AnimatePresence>{open && expense && <motion.div className="dialog-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
    <motion.section ref={dialogRef} className="report-dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-expense-title" aria-describedby="delete-expense-intro" initial={{ opacity: 0, y: 18, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12, scale: .98 }} transition={{ duration: .2 }}>
      <div className="report-dialog__top"><span className="report-dialog__icon"><Trash2 size={18} /></span><button className="icon-button" onClick={close} aria-label="Close without deleting"><X size={19} /></button></div>
      <h2 id="delete-expense-title">Delete this expense?</h2>
      <p className="report-dialog__intro" id="delete-expense-intro">It will be removed from your records and totals. This can't be undone.</p>
      {error && <div className="auth-message auth-message--error" role="alert">{error}</div>}
      <div className="review-summary"><span><Fuel size={15} /> Category</span><strong>{expenseCategoryLabel(expense.category)}</strong><span><Wallet size={15} /> Amount</span><strong>{formatCurrencyAmount(Number(expense.amount), expense.currency_code)}</strong><span><Clock3 size={15} /> Paid</span><strong>{new Date(expense.occurred_at).toLocaleString()}</strong></div>
      <div className="review-actions expense-delete-actions"><button type="button" className="outline-button" onClick={close} disabled={busy}>{gone ? "Close" : "Keep it"}</button>{!gone && <button type="button" className="outline-button expense-delete-confirm" onClick={() => void confirm()} disabled={busy}><Trash2 size={15} /> {busy ? "Deleting…" : "Delete"}</button>}</div>
    </motion.section>
  </motion.div>}</AnimatePresence>;
}
