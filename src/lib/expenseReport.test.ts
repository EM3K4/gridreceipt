import assert from "node:assert/strict";
import test from "node:test";
import { ExpenseNotFoundError, createExpense, deleteExpense, expenseInsertPayload } from "./data.ts";
import { DEFAULT_CURRENCY, EXPENSE_AMOUNT_MAX, EXPENSE_CATEGORIES, EXPENSE_CURRENCIES, EXPENSE_NOTE_MAX_LENGTH, describeExpenseError, expenseCategoryLabel, parseExpenseAmount, validateExpense } from "./expenseReport.ts";
import type { ExpenseInput, ValidExpense } from "./expenseReport.ts";
import { RequestTimeoutError, isRequestTimeout } from "./fetchTimeout.ts";
import { toDateTimeLocalValue } from "./outageReport.ts";

const NOW = new Date("2026-12-16T12:00:00.000Z");
const at = (minutes: number) => toDateTimeLocalValue(new Date(NOW.getTime() + minutes * 60000));
const EVENTS = [{ id: "event-1" }, { id: "event-2" }];
const input = (over: Partial<ExpenseInput> = {}): ExpenseInput => ({ category: "generator_fuel", amount: "12,500.50", currencyCode: "NGN", occurredAt: at(-60), electricityEventId: "", description: "", ...over });
const valid: ValidExpense = { category: "generator_fuel", amount: 12500.5, currencyCode: "NGN", occurredAt: "2026-12-16T11:00:00.000Z", electricityEventId: null, description: "" };

const refusal = (over: Partial<ExpenseInput>) => {
  const result = validateExpense(input(over), EVENTS, NOW);
  assert.equal(result.ok, false, `expected a refusal for ${JSON.stringify(over)}`);
  return result.ok ? "" : result.message;
};

// --- amounts ---

test("plain and comma-grouped amounts are read exactly", () => {
  for (const [text, expected] of [["12500", 12500], ["12,500", 12500], [" 1,234,567.89 ", 1234567.89], ["0.5", 0.5], ["7.05", 7.05]] as const) assert.equal(parseExpenseAmount(text), expected);
});

test("ambiguous or malformed amounts are refused, not guessed", () => {
  for (const text of ["", "1,5", "0,500", "0,000.50", "000,500", "12,50", "1,2345", "12.505", "1.234,50", "-5", "+5", "1e5", "Infinity", "NaN", "0x10", "12 500", "₦500", ".5", "5."]) assert.equal(parseExpenseAmount(text), null, text);
});

// --- validation ---

test("a valid expense is normalized for saving", () => {
  assert.deepEqual(validateExpense(input({ description: "  10 litres  ", electricityEventId: "event-2" }), EVENTS, NOW), {
    ok: true, value: { category: "generator_fuel", amount: 12500.5, currencyCode: "NGN", occurredAt: "2026-12-16T11:00:00.000Z", electricityEventId: "event-2", description: "10 litres" },
  });
});

test("an unlinked expense saves no outage and needs no outages to exist", () => {
  const result = validateExpense(input(), [], NOW);
  assert.ok(result.ok);
  assert.equal(result.value.electricityEventId, null);
});

test("each invalid field gets its own message", () => {
  assert.match(refusal({ category: "" }), /what the expense was for/);
  assert.match(refusal({ category: "groceries" }), /what the expense was for/);
  assert.match(refusal({ amount: "  " }), /Enter the amount/);
  assert.match(refusal({ amount: "1,5" }), /up to 2 decimal places/);
  assert.match(refusal({ amount: "0.00" }), /more than zero/);
  assert.match(refusal({ currencyCode: "ngn" }), /currency/);
  assert.match(refusal({ occurredAt: "" }), /when you paid/);
  assert.match(refusal({ occurredAt: at(1) }), /past or present/);
  assert.match(refusal({ occurredAt: "0026-12-16T10:00" }), /year/);
  assert.match(refusal({ electricityEventId: "someone-elses" }), /no longer in your records/);
});

test("the amount and note limits are inclusive", () => {
  assert.ok(validateExpense(input({ amount: String(EXPENSE_AMOUNT_MAX) }), EVENTS, NOW).ok);
  assert.match(refusal({ amount: `${EXPENSE_AMOUNT_MAX}.01` }), /too large/);
  assert.ok(validateExpense(input({ description: "x".repeat(EXPENSE_NOTE_MAX_LENGTH) }), EVENTS, NOW).ok);
  assert.match(refusal({ description: "x".repeat(EXPENSE_NOTE_MAX_LENGTH + 1) }), /300 characters/);
});

test("the form offers exactly the categories and currency format the database accepts", () => {
  assert.deepEqual(EXPENSE_CATEGORIES.map((item) => item.value).sort(), ["alternative_electricity_purchase", "generator_fuel", "maintenance", "other"]);
  assert.equal(EXPENSE_CURRENCIES[0], DEFAULT_CURRENCY);
  for (const code of EXPENSE_CURRENCIES) assert.match(code, /^[A-Z]{3}$/);
});

test("categories have readable labels, including one this version doesn't know", () => {
  assert.equal(expenseCategoryLabel("generator_fuel"), "Generator fuel");
  assert.equal(expenseCategoryLabel("solar_panels"), "solar panels");
});

// --- requests ---

interface Call { table: string; op: string; payload?: unknown; filters: Array<[string, unknown]> }
function fakeClient(result: { data: unknown; error: unknown }, calls: Call[]) {
  return {
    from(table: string) {
      const call: Call = { table, op: "", filters: [] };
      calls.push(call);
      const query = {
        insert: (payload: unknown) => { call.op = "insert"; call.payload = payload; return query; },
        delete: () => { call.op = "delete"; return query; },
        select: () => query,
        eq: (column: string, value: unknown) => { call.filters.push([column, value]); return query; },
        single: () => Promise.resolve(result),
        maybeSingle: () => Promise.resolve(result),
      };
      return query;
    },
  } as never;
}

test("saving sends only columns the client may insert, owned by the signed-in person", async () => {
  const calls: Call[] = [];
  await createExpense(fakeClient({ data: { id: "x1" }, error: null }, calls), "user-1", valid);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].table, "expenses");
  assert.equal(calls[0].op, "insert");
  assert.deepEqual(calls[0].payload, { owner_id: "user-1", electricity_event_id: null, category: "generator_fuel", amount: 12500.5, currency_code: "NGN", occurred_at: "2026-12-16T11:00:00.000Z", description: null });
});

test("a note is trimmed and a blank one is stored as null", () => {
  assert.equal(expenseInsertPayload("u", { ...valid, description: " fuel " }).description, "fuel");
  assert.equal(expenseInsertPayload("u", { ...valid, description: "   " }).description, null);
});

test("deleting targets one expense and only the signed-in person's", async () => {
  const calls: Call[] = [];
  await deleteExpense(fakeClient({ data: { id: "x1" }, error: null }, calls), "user-1", "x1");
  assert.equal(calls[0].op, "delete");
  assert.deepEqual(calls[0].filters, [["id", "x1"], ["owner_id", "user-1"]]);
});

test("deleting nothing is reported, not treated as success", async () => {
  await assert.rejects(deleteExpense(fakeClient({ data: null, error: null }, []), "user-1", "x1"), ExpenseNotFoundError);
});

test("database errors reach the caller", async () => {
  const error = { code: "42501", message: "permission denied" };
  await assert.rejects(createExpense(fakeClient({ data: null, error }, []), "user-1", valid), (thrown) => thrown === error);
  await assert.rejects(deleteExpense(fakeClient({ data: null, error }, []), "user-1", "x1"), (thrown) => thrown === error);
});

// --- messages ---

test("a timeout is recognised in both error shapes, and other failures are not", () => {
  assert.equal(isRequestTimeout(new RequestTimeoutError()), true);
  assert.equal(isRequestTimeout({ message: "RequestTimeoutError: The request timed out." }), true);
  for (const other of [null, undefined, "RequestTimeoutError", {}, { message: 5 }, { message: "TypeError: Failed to fetch" }, new ExpenseNotFoundError()]) assert.equal(isRequestTimeout(other), false);
});

test("a timeout warns about duplicates when saving, in both error shapes", () => {
  for (const error of [new RequestTimeoutError(), { message: "RequestTimeoutError: The request timed out." }]) {
    assert.match(describeExpenseError(error, "save"), /can't confirm it was saved.*duplicate/);
    assert.match(describeExpenseError(error, "delete"), /can't confirm it was deleted/);
  }
});

test("known failures get specific messages and raw database text is never shown", () => {
  assert.match(describeExpenseError(new ExpenseNotFoundError(), "delete"), /already deleted/);
  assert.match(describeExpenseError({ code: "23503", message: 'violates foreign key constraint "expenses_event_owner_fk"' }, "save"), /outage is no longer in your records/);
  assert.match(describeExpenseError({ code: "23514", message: 'violates check constraint "expenses_amount_check"' }, "save"), /more than zero/);
  assert.match(describeExpenseError({ code: "42501", message: "new row violates row-level security policy" }, "save"), /isn't permitted/);
  assert.match(describeExpenseError({ message: "TypeError: Failed to fetch" }, "save"), /couldn't reach GridReceipt/);
  assert.equal(describeExpenseError({ code: "XX000", message: "secret internals" }, "save"), "We couldn't save this expense. Please try again.");
  assert.equal(describeExpenseError(null, "delete"), "We couldn't delete this expense. Please try again.");
});
