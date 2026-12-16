import type { SupabaseClient } from "@supabase/supabase-js";

export type AccountType = "household" | "business";

export interface Profile {
  id: string;
  display_name: string;
  account_type: AccountType;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
}

export function profileInsertPayload(userId: string, displayName: string) {
  return { id: userId, display_name: displayName.trim() };
}

export async function getOwnProfile(client: SupabaseClient, userId: string) {
  const { data, error } = await client
    .from("profiles")
    .select("id, display_name, account_type, avatar_url, created_at, updated_at")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  return data as Profile | null;
}

export async function createOwnProfile(client: SupabaseClient, userId: string, displayName: string) {
  const { data, error } = await client
    .from("profiles")
    .insert(profileInsertPayload(userId, displayName))
    .select("id, display_name, account_type, avatar_url, created_at, updated_at")
    .single();
  if (error) throw error;
  return data as Profile;
}

export async function updateOwnDisplayName(client: SupabaseClient, userId: string, displayName: string) {
  const { data, error } = await client
    .from("profiles")
    .update({ display_name: displayName.trim() })
    .eq("id", userId)
    .select("id, display_name, account_type, avatar_url, created_at, updated_at")
    .single();
  if (error) throw error;
  return data as Profile;
}
