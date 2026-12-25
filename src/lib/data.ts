import type { SupabaseClient } from "@supabase/supabase-js";
import type { ValidExpense } from "./expenseReport";
import type { AccountType } from "./profiles";

export interface Area {
  id: string;
  country_code: string;
  country_name: string;
  administrative_region: string;
  locality: string;
  neighborhood_name: string | null;
  centroid_latitude: number | null;
  centroid_longitude: number | null;
  parent_area_id: string | null;
}

export interface ElectricityEvent {
  id: string;
  owner_id: string;
  area_id: string;
  started_at: string;
  restored_at: string | null;
  reported_at: string;
  source_type: "manual" | "historical";
  description: string | null;
  created_at: string;
  updated_at: string;
}

export interface Expense {
  id: string;
  owner_id: string;
  electricity_event_id: string | null;
  category: "generator_fuel" | "maintenance" | "alternative_electricity_purchase" | "other";
  amount: number;
  currency_code: string;
  occurred_at: string;
  description: string | null;
  created_at: string;
  updated_at: string;
}

export interface BusinessImpact {
  id: string;
  owner_id: string;
  electricity_event_id: string;
  productive_hours_lost: number;
  operations_stopped: boolean;
  estimated_financial_impact: number | null;
  estimated_impact_currency_code: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface DashboardData {
  areas: Area[];
  events: ElectricityEvent[];
  expenses: Expense[];
  businessImpact: BusinessImpact[];
}

export function shouldFetchBusinessImpact(accountType: AccountType) {
  return accountType === "business";
}

export async function fetchDashboardData(client: SupabaseClient, userId: string, accountType: AccountType): Promise<DashboardData> {
  const [areasResult, eventsResult, expensesResult, impactResult] = await Promise.all([
    client.from("areas").select("id,country_code,country_name,administrative_region,locality,neighborhood_name,centroid_latitude,centroid_longitude,parent_area_id").order("country_name").order("administrative_region").order("locality"),
    client.from("electricity_events").select(EVENT_COLUMNS).eq("owner_id", userId).order("started_at", { ascending: false }),
    client.from("expenses").select(EXPENSE_COLUMNS).eq("owner_id", userId).order("occurred_at", { ascending: false }),
    shouldFetchBusinessImpact(accountType)
      ? client.from("business_impact").select("id,owner_id,electricity_event_id,productive_hours_lost,operations_stopped,estimated_financial_impact,estimated_impact_currency_code,notes,created_at,updated_at").eq("owner_id", userId).order("created_at", { ascending: false })
      : Promise.resolve({ data: [], error: null }),
  ]);

  const firstError = areasResult.error ?? eventsResult.error ?? expensesResult.error ?? impactResult.error;
  if (firstError) throw firstError;

  return {
    areas: (areasResult.data ?? []) as Area[],
    events: (eventsResult.data ?? []) as ElectricityEvent[],
    expenses: (expensesResult.data ?? []) as Expense[],
    businessImpact: (impactResult.data ?? []) as BusinessImpact[],
  };
}

const EVENT_COLUMNS = "id,owner_id,area_id,started_at,restored_at,reported_at,source_type,description,created_at,updated_at";
const EXPENSE_COLUMNS = "id,owner_id,electricity_event_id,category,amount,currency_code,occurred_at,description,created_at,updated_at";

/**
 * Columns a client sends when reporting an outage. `reported_at`, `source_type`, `restored_at`
 * and the row id are left to the database defaults.
 */
export function outageInsertPayload(userId: string, input: { areaId: string; startedAt: string; description: string }) {
  return {
    owner_id: userId,
    area_id: input.areaId,
    started_at: input.startedAt,
    description: input.description.trim() || null,
  };
}

export async function createOutageReport(client: SupabaseClient, userId: string, input: { areaId: string; startedAt: string; description: string }) {
  const { data, error } = await client
    .from("electricity_events")
    .insert(outageInsertPayload(userId, input))
    .select(EVENT_COLUMNS)
    .single();
  if (error) throw error;
  return data as ElectricityEvent;
}

/** Raised when no ongoing outage owned by the person matched, so nothing was changed. */
export class OutageNotRestorableError extends Error {
  constructor() {
    super("The outage is already restored or is no longer available.");
    this.name = "OutageNotRestorableError";
  }
}

export function outageRestorationPayload(restoredAtIso: string) {
  return { restored_at: restoredAtIso };
}

/**
 * Marks the person's own ongoing outage as restored by setting `restored_at` on the existing row.
 * It never creates a second event, and it only matches a row that is still ongoing, so a repeated
 * or stale request cannot overwrite an existing restoration time. Row-level security still applies.
 */
export async function restoreOutage(client: SupabaseClient, userId: string, eventId: string, restoredAtIso: string) {
  const { data, error } = await client
    .from("electricity_events")
    .update(outageRestorationPayload(restoredAtIso))
    .eq("id", eventId)
    .eq("owner_id", userId)
    .is("restored_at", null)
    .select(EVENT_COLUMNS)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new OutageNotRestorableError();
  return data as ElectricityEvent;
}

/** Columns a client sends when recording an expense. The id and record times are database defaults. */
export function expenseInsertPayload(userId: string, input: ValidExpense) {
  return {
    owner_id: userId,
    electricity_event_id: input.electricityEventId,
    category: input.category,
    amount: input.amount,
    currency_code: input.currencyCode,
    occurred_at: input.occurredAt,
    description: input.description.trim() || null,
  };
}

export async function createExpense(client: SupabaseClient, userId: string, input: ValidExpense) {
  const { data, error } = await client
    .from("expenses")
    .insert(expenseInsertPayload(userId, input))
    .select(EXPENSE_COLUMNS)
    .single();
  if (error) throw error;
  return data as Expense;
}

/** Raised when no expense owned by the person matched, so nothing was deleted. */
export class ExpenseNotFoundError extends Error {
  constructor() {
    super("The expense is already deleted or is no longer available.");
    this.name = "ExpenseNotFoundError";
  }
}

/** Permanently deletes one of the person's own expenses. Row-level security still applies. */
export async function deleteExpense(client: SupabaseClient, userId: string, expenseId: string) {
  const { data, error } = await client
    .from("expenses")
    .delete()
    .eq("id", expenseId)
    .eq("owner_id", userId)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new ExpenseNotFoundError();
}

/**
 * Areas a person can report an outage against: those that are not the parent of another area.
 * A broad parent (for example the state) stays in the area directory but is not a reportable
 * locality. Uses the existing `parent_area_id` hierarchy; an area with no children stays reportable.
 */
export function reportableAreas<T extends { id: string; parent_area_id: string | null }>(areas: readonly T[]): T[] {
  const parentIds = new Set(areas.map((area) => area.parent_area_id).filter((id): id is string => Boolean(id)));
  return areas.filter((area) => !parentIds.has(area.id));
}

export function areaLabel(area: Area) {
  return [area.neighborhood_name, area.locality, area.administrative_region, area.country_name]
    .filter(Boolean)
    .join(", ");
}

export function formatCurrencyAmount(amount: number, currencyCode: string) {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency: currencyCode, maximumFractionDigits: 2 }).format(amount);
  } catch {
    return `${amount.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${currencyCode}`;
  }
}
