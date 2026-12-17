export type ProtectedPage = "home" | "map" | "activity" | "profile";

export const protectedPagePaths: Record<ProtectedPage, string> = {
  home: "/app",
  map: "/app/map",
  activity: "/app/activity",
  profile: "/app/profile",
};

/** Drops trailing slashes so `/app/map/` resolves like `/app/map`. */
export function normalizePathname(pathname: string) {
  const trimmed = pathname.replace(/\/+$/, "");
  return trimmed || "/";
}

export function protectedPageForPath(pathname: string): ProtectedPage {
  const normalized = normalizePathname(pathname);
  const match = Object.entries(protectedPagePaths).find(([, path]) => path === normalized);
  return (match?.[0] as ProtectedPage | undefined) ?? "home";
}
