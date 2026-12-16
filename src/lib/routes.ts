export type ProtectedPage = "home" | "map" | "activity" | "profile";

export const protectedPagePaths: Record<ProtectedPage, string> = {
  home: "/app",
  map: "/app/map",
  activity: "/app/activity",
  profile: "/app/profile",
};

export function protectedPageForPath(pathname: string): ProtectedPage {
  const match = Object.entries(protectedPagePaths).find(([, path]) => path === pathname);
  return (match?.[0] as ProtectedPage | undefined) ?? "home";
}
