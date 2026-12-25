import type { ElectricityEvent, Expense } from "./data";
import { parseDateTimeLocal, type ValidationResult } from "./outageReport.ts";

/** Pure helpers for recording and deleting personal energy expenses. No network access. */

export type ExpenseCategory = Expense["category"];

/** The categories the database accepts, in the order the form shows them. */
export const EXPENSE_CATEGORIES: ReadonlyArray<{ value: ExpenseCategory; label: string }> = [
  { value: "generator_fuel", label: "Generator fuel" },
  { value: "alternative_electricity_purchase", label: "Alternative electricity" },
  { value: "maintenance", label: "Maintenance" },
  { value: "other", label: "Other" },
];

export const DEFAULT_CURRENCY = "NGN";
export const EXPENSE_CURRENCIES: readonly string[] = [DEFAULT_CURRENCY, "USD", "GBP", "EUR", "GHS", "KES", "ZAR"];

export const EXPENSE_NOTE_MAX_LENGTH = 300;
// Catches a slipped finger, not a real purchase. The database itself accepts larger amounts.
export const EXPENSE_AMOUNT_MAX = 1_000_000_000;
// Guards against a mistyped year in a datetime-local field (for example 0026).
const EARLIEST_PLAUSIBLE_TIME = Date.UTC(2000, 0, 1);

export function expenseCategoryLabel(category: string) {
  return EXPENSE_CATEGORIES.find((item) => item.value === category)?.label ?? category.replaceAll("_", " ");
}

/**
 * Reads an amount typed as "12500", "12,500" or "12,500.50". A comma is only ever a thousands
 * separator, so "1,5" is refused rather than guessed. Returns null when it isn't a plain amount.
 */
export function parseExpenseAmount(value: string): number | null {
  const text = value.trim();
  if (!/^(\d+|\d{1,3}(,\d{3})+)(\.\d{1,2})?$/.test(text)) return null;
  return Number(text.replaceAll(",", ""));
}

export interface ExpenseInput {
  category: string;
  amount: string;
  currencyCode: string;
  /** A datetime-local value. */
  occurredAt: string;
  /** Empty when the expense isn't linked to an outage. */
  electricityEventId: string;
  description: string;
}

export interface ValidExpense {
  category: ExpenseCategory;
  amount: number;
  currencyCode: string;
  /** ISO 8601 UTC timestamp. */
  occurredAt: string;
  electricityEventId: string | null;
  description: string;
}

const fail = (message: string): { ok: false; message: string } => ({ ok: false, message });

export function validateExpense(input: ExpenseInput, events: ReadonlyArray<Pick<ElectricityEvent, "id">>, now: Date): ValidationResult<ValidExpense> {
  const category = EXPENSE_CATEGORIES.find((item) => item.value === input.category)?.value;
  if (!category) return fail("Choose what the expense was for.");
  if (!input.amount.trim()) return fail("Enter the amount you spent.");
  const amount = parseExpenseAmount(input.amount);
  if (amount === null) return fail("Enter the amount as a number with up to 2 decimal places, for example 12,500.50.");
  if (amount <= 0) return fail("The amount must be more than zero.");
  if (amount > EXPENSE_AMOUNT_MAX) return fail("That amount looks too large. Check it and try again.");
  if (!EXPENSE_CURRENCIES.includes(input.currencyCode)) return fail("Choose a currency from the list.");
  const occurred = parseDateTimeLocal(input.occurredAt);
  if (!occurred) return fail("Enter when you paid.");
  if (occurred.getTime() > now.getTime()) return fail("The payment time must be in the past or present.");
  if (occurred.getTime() < EARLIEST_PLAUSIBLE_TIME) return fail("Check the year of the payment.");
  if (input.electricityEventId && !events.some((event) => event.id === input.electricityEventId)) return fail("That outage is no longer in your records. Choose another, or leave it unlinked.");
  const description = input.description.trim();
  if (description.length > EXPENSE_NOTE_MAX_LENGTH) return fail(`Keep the note to ${EXPENSE_NOTE_MAX_LENGTH} characters or fewer.`);
  return { ok: true, value: { category, amount, currencyCode: input.currencyCode, occurredAt: occurred.toISOString(), electricityEventId: input.electricityEventId || null, description } };
}

function readString(value: unknown, key: string) {
  if (typeof value !== "object" || value === null) return "";
  const field = (value as Record<string, unknown>)[key];
  return typeof field === "string" ? field : "";
}

/** Turns a failed save or delete into a message a person can act on. */
export function describeExpenseError(error: unknown, action: "save" | "delete") {
  const code = readString(error, "code");
  const name = readString(error, "name");
  const message = readString(error, "message");
  const text = `${message} ${readString(error, "details")}`;

  if (name === "ExpenseNotFoundError") return "This expense was already deleted or is no longer available. Your records have been refreshed.";
  if (text.includes("expenses_event_owner_fk")) return "That outage is no longer in your records. Choose another, or leave it unlinked.";
  if (text.includes("expenses_amount_check")) return "The amount must be more than zero.";
  if (code === "42501" || /row-level security|permission denied/i.test(text)) return "Your account isn't permitted to do that. Sign out and back in, then try again.";
  // postgrest-js returns a plain object whose message names the failure; accept both shapes.
  if (name === "RequestTimeoutError" || message.startsWith("RequestTimeoutError:")) return action === "save"
    ? "The request took too long, so we can't confirm it was saved. Check your Activity page before trying again, to avoid a duplicate expense."
    : "The request took too long, so we can't confirm it was deleted. Refresh your records before trying again.";
  if (/failed to fetch|networkerror|network request failed|load failed/i.test(text)) return "We couldn't reach GridReceipt. Check your connection and try again.";
  return action === "save"
    ? "We couldn't save this expense. Please try again."
    : "We couldn't delete this expense. Please try again.";
}
