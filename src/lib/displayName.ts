export const DISPLAY_NAME_MIN_LENGTH = 2;
export const DISPLAY_NAME_MAX_LENGTH = 80;

function cleanName(value: string) {
  const collapsed = value.replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim();
  return Array.from(collapsed).slice(0, DISPLAY_NAME_MAX_LENGTH).join("").trim();
}

/**
 * A starting value for the onboarding display name, taken from the name a sign-in provider such as
 * Google supplies. It only pre-fills the form: the person still reviews it and submits it, and it
 * is validated like anything they type. Anything that is not a usable string yields "".
 */
export function suggestedDisplayName(userMetadata: unknown) {
  if (typeof userMetadata !== "object" || userMetadata === null) return "";
  const record = userMetadata as Record<string, unknown>;
  for (const key of ["full_name", "name"]) {
    const value = record[key];
    if (typeof value !== "string") continue;
    const cleaned = cleanName(value);
    if (cleaned.length >= DISPLAY_NAME_MIN_LENGTH) return cleaned;
  }
  return "";
}
