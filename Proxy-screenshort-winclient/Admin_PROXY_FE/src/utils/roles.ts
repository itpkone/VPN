// Frontend mirror of the backend role hierarchy (BE_PROXY/src/utils/rank.ts).
// The backend is the source of truth & enforces everything; this only shapes UI.

export type Role = "user" | "trainer" | "leader" | "manager" | "oa" | "it-hardware" | "dev";

export const RANK: Record<string, number> = {
  user: 1,
  trainer: 2,
  leader: 3,
  manager: 4,
  oa: 5,
  "it-hardware": 5.5,
  dev: 6,
  admin: 3, // legacy
};

const ALL_ROLES: Role[] = ["user", "trainer", "leader", "manager", "oa", "it-hardware", "dev"];

export const ROLE_LABEL: Record<string, string> = {
  user: "User",
  trainer: "Trainer",
  leader: "Leader",
  manager: "Manager",
  oa: "OA",
  "it-hardware": "IT-HARDWARE",
  dev: "Dev",
};

/** Only dev sees all websites. OA must be assigned websites too. */
export function isGlobalRole(role: string): boolean {
  return role === "dev";
}

export function hasGlobalWebsiteAccess(role: string): boolean {
  return role === "dev" || role === "it-hardware";
}

export function canAccessPage(role: string, pathname: string): boolean {
  return role !== "it-hardware" || ["/user-manage", "/admin-manage", "/groups"].includes(pathname);
}

/** trainer / oa may view but never create/update/delete. */
export function isReadOnly(role: string): boolean {
  return role === "trainer" || role === "oa";
}

/** Which roles this account may create (dev→all, manager→trainer/leader/user, leader→user). */
export function creatableRoles(creator: string): Role[] {
  switch (creator) {
    case "dev":
      return ["trainer", "leader", "manager", "oa", "user", "it-hardware", "dev"];
    case "it-hardware":
      return ["user", "it-hardware"];
    case "manager":
      return ["manager", "leader", "trainer", "user"];
    case "leader":
      return ["leader", "trainer", "user"];
    case "oa":
      return ["oa"]; // OA may add members — OA accounts only
    default:
      return [];
  }
}

/** May this account create anything at all? (leader/manager/dev; oa → OA-accounts only) */
export function canCreate(role: string): boolean {
  return creatableRoles(role).length > 0;
}

/** May this account update/delete anything at all? (leader/manager/dev; oa stays view-only) */
export function canMutate(role: string): boolean {
  return role !== "oa" && creatableRoles(role).length > 0;
}

/** May viewerRole edit/delete an account of targetRole? (BE mirror: rank.canEditTarget) */
export function canMutateTarget(viewerRole: string, targetRole: string): boolean {
  if (viewerRole === "it-hardware") return targetRole === "user" || targetRole === "it-hardware";
  if (viewerRole === "oa") return ["user", "trainer", "leader", "manager"].includes(targetRole);
  if (viewerRole === "dev") return true;
  return creatableRoles(viewerRole).includes(targetRole as Role);
}

/** Screenshot access mirrors the backend allowlist. */
export function canViewScreen(role: string): boolean {
  return ["dev", "manager", "leader", "oa", "trainer"].includes(role);
}

/** Roles a viewer may see in lists (own rank and below); global roles see all. */
export function visibleRoles(viewer: string): Role[] {
  if (viewer === "it-hardware") return ["user", "it-hardware"];
  if (isGlobalRole(viewer)) return [...ALL_ROLES];
  const vr = RANK[viewer] ?? 0;
  return ALL_ROLES.filter((r) => (RANK[r] ?? 99) <= vr);
}

/** Staff roles (everything except plain VPN `user`) a viewer may see — for the admin list. */
export function visibleStaffRoles(viewer: string): Role[] {
  return visibleRoles(viewer).filter((r) => r !== "user");
}
