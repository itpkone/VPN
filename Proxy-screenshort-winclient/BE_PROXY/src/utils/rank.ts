/**
 * Unified role hierarchy for backend (dashboard) access.
 *
 * Everyone lives in the `User` collection with a `role`. Backend visibility and
 * mutation rights follow TWO dimensions:
 *   1. website scope  — every role including OA only its assigned website(s);
 *                       only dev is global (all websites).
 *   2. rank           — a principal sees its own rank and BELOW.
 *
 * Rules:
 *   user     → uses VPN, CANNOT log in to the backend.
 *   trainer  → login, read-only, screen recordings within website + rank scope.
 *   leader   → login, CRUD `user`, sees trainer+user in its website (NOT manager).
 *   manager  → login, CRUD trainer/leader/user, sees leader+trainer+user in its website.
 *   oa       → login, sees its own websites and roles up to OA;
 *              and may CREATE exactly one role: `oa` (owner's call — OA grows its own
 *              peer count). It may edit/delete user/trainer/leader/manager in scope.
 *   dev      → full access, everything.
 */

export type Role = 'user' | 'trainer' | 'leader' | 'manager' | 'oa' | 'it-hardware' | 'dev';

/** Numeric rank — higher = more senior. Drives "see own rank and below". */
export const RANK: Record<string, number> = {
    user: 1,
    trainer: 2,
    leader: 3,
    manager: 4,
    oa: 5, // website-scoped auditor
    'it-hardware': 5.5, // separate account-management role, not a rank-based viewer
    dev: 6, // full access
    // legacy: old 'admin' accounts live in AdminAccount and can no longer log in,
    // but keep a rank so any stray reference sorts sanely.
    admin: 3,
};

const ALL_ROLES: Role[] = ['user', 'trainer', 'leader', 'manager', 'oa', 'it-hardware', 'dev'];

/** Roles allowed to authenticate against the backend (`user` cannot). */
export const BACKEND_ROLES: Role[] = ['trainer', 'leader', 'manager', 'oa', 'it-hardware', 'dev'];

export function canLoginBackend(role: string): boolean {
    return (BACKEND_ROLES as string[]).includes(role);
}

/** Only dev may bypass website and rank scope. */
export function isGlobalRole(role: string): boolean {
    return role === 'dev';
}

/** Website access does not grant visibility or mutation rights over other roles. */
export function hasGlobalWebsiteAccess(role: string): boolean {
    return role === 'dev' || role === 'it-hardware';
}

/** Read-only principals may view but never create/update/delete. */
export function isReadOnlyRole(role: string): boolean {
    return role === 'trainer' || role === 'oa';
}

/** Only these roles may view screen recordings, within existing scope + rank. */
export function canViewScreenRole(role: string): boolean {
    return ['dev', 'manager', 'leader', 'oa', 'trainer'].includes(role);
}

/**
 * Which roles `creator` may create:
 *   dev     → everyone
 *   manager → manager, leader, trainer, user
 *   leader  → user
 *   oa      → oa only (view-only auditor, but the owner lets OA recruit peers)
 *   trainer / user → none
 */
export function creatableRoles(creator: string): string[] {
    switch (creator) {
        case 'dev':
            return ['trainer', 'leader', 'manager', 'oa', 'user', 'it-hardware', 'dev'];
        case 'it-hardware':
            return ['user', 'it-hardware'];
        case 'manager':
            return ['manager', 'leader', 'trainer', 'user'];
        case 'leader':
            return ['leader', 'trainer', 'user'];
        case 'oa':
            return ['oa']; // OA may add members, but only OA accounts
        default:
            return [];
    }
}

export function canCreateRole(creator: string, target: string): boolean {
    return creatableRoles(creator).includes(target);
}

/**
 * May `viewerRole` edit/delete an account of `targetRole`?
 * OA may edit/delete user/trainer/leader/manager within its websites,
 * but never OA or DEV accounts. Changing roles is checked separately.
 */
export function canEditTarget(viewerRole: string, targetRole: string): boolean {
    if (viewerRole === 'it-hardware') return targetRole === 'user' || targetRole === 'it-hardware';
    if (viewerRole === 'oa') return ['user', 'trainer', 'leader', 'manager'].includes(targetRole);
    if (isGlobalRole(viewerRole)) return true; // dev
    return canCreateRole(viewerRole, targetRole); // scoped: rank-below only
}

/** May this principal create/update/delete anything at all? */
export function canMutate(role: string): boolean {
    return creatableRoles(role).length > 0;
}

/**
 * Can a viewer see a target, rank-wise? Global roles see all; otherwise the
 * target's rank must be <= the viewer's rank.
 */
export function canSeeRole(viewerRole: string, targetRole: string): boolean {
    if (viewerRole === 'it-hardware') return targetRole === 'user' || targetRole === 'it-hardware';
    if (isGlobalRole(viewerRole)) return true;
    return (RANK[targetRole] ?? 99) <= (RANK[viewerRole] ?? 0);
}

/** Roles a viewer may see (own rank and below) — for building list/query filters. */
export function visibleRoles(viewerRole: string): string[] {
    if (viewerRole === 'it-hardware') return ['user', 'it-hardware'];
    if (isGlobalRole(viewerRole)) return [...ALL_ROLES];
    const vr = RANK[viewerRole] ?? 0;
    return ALL_ROLES.filter((r) => (RANK[r] ?? 99) <= vr);
}
