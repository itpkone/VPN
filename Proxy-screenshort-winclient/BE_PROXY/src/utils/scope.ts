import { Types } from 'mongoose';
import { hasGlobalWebsiteAccess, isGlobalRole, visibleRoles } from './rank';

/**
 * Website-based access scope for the logged-in principal.
 *
 * Semantics (see auth.middleware):
 *  - dev                                → fullAccess = true  (all websites)
 *  - every other role, including oa     → own websites only; empty means none
 */
export interface AuthScope {
    role: string;
    websites: string[];
    fullAccess: boolean;
}

/**
 * Mongo filter fragment limiting to the roles a viewer may see (its own rank
 * and below). Only dev sees every role → `{}`.
 */
export function roleRankFilter(auth?: AuthScope): Record<string, any> {
    if (auth && isGlobalRole(auth.role)) return {};
    return { role: { $in: auth ? visibleRoles(auth.role) : [] } };
}

/**
 * Combined backend list filter: website scope ∩ rank-visible roles. Use for
 * the account list so a leader never sees a manager, a manager never sees dev,
 * and scoped roles never see other websites.
 */
export function accountScopeFilter(auth?: AuthScope): Record<string, any> {
    return { ...websiteScopeFilter(auth), ...roleRankFilter(auth) };
}

/**
 * Mongo filter fragment restricting a website-owning collection (e.g. User) to
 * the requester's scope. Full-access principals get `{}` (no restriction);
 * scoped admins are limited to docs whose `websites` array intersects theirs.
 */
export function websiteScopeFilter(auth?: AuthScope): Record<string, any> {
    if (auth && hasGlobalWebsiteAccess(auth.role)) return {};
    return {
        websites: { $in: (auth?.websites ?? []).map((id) => new Types.ObjectId(id)) },
    };
}

/**
 * True if every id in `ids` is within the requester's scope (or full access).
 * Used to reject a scoped admin assigning a resource to a website they don't own.
 */
export function idsWithinScope(auth: AuthScope | undefined, ids: string[]): boolean {
    if (!auth) return false;
    if (hasGlobalWebsiteAccess(auth.role)) return true;
    const allowed = new Set(auth.websites.map(String));
    return ids.every((id) => allowed.has(String(id)));
}

/**
 * True if a target document's websites intersect the requester's scope
 * (or the requester has full access). Used to guard get/update/delete by id.
 */
export function docWithinScope(auth: AuthScope | undefined, docWebsites: any[]): boolean {
    if (!auth) return false;
    if (hasGlobalWebsiteAccess(auth.role)) return true;
    const allowed = new Set(auth.websites.map(String));
    return (docWebsites ?? []).some((w) => allowed.has(String(w)));
}

/** Membership writes must not affect accounts that also belong to another tenant. */
export function accountWriteScopeFilter(auth?: AuthScope): Record<string, any> {
    if (auth && hasGlobalWebsiteAccess(auth.role)) return roleRankFilter(auth);
    const ids = (auth?.websites ?? []).map(id => new Types.ObjectId(id));
    return { ...roleRankFilter(auth), websites: { $in: ids, $not: { $elemMatch: { $nin: ids } } } };
}
