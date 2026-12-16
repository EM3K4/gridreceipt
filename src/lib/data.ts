import type { SupabaseClient } from "@supabase/supabase-js";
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
    client.from("electricity_events").select("id,owner_id,area_id,started_at,restored_at,reported_at,source_type,description,created_at,updated_at").eq("owner_id", userId).order("started_at", { ascending: false }),
    client.from("expenses").select("id,owner_id,electricity_event_id,category,amount,currency_code,occurred_at,description,created_at,updated_at").eq("owner_id", userId).order("occurred_at", { ascending: false }),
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

export async function createOutageReport(client: SupabaseClient, userId: string, input: { areaId: string; startedAt: string; description: string }) {
  const { data, error } = await client
    .from("electricity_events")
    .insert({
      owner_id: userId,
      area_id: input.areaId,
      started_at: input.startedAt,
      description: input.description.trim() || null,
    })
    .select("id,owner_id,area_id,started_at,restored_at,reported_at,source_type,description,created_at,updated_at")
    .single();
  if (error) throw error;
  return data as ElectricityEvent;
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
