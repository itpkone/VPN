import { createHash, timingSafeEqual } from 'crypto';

export type Employee = { id: string; name: string; brandId: string | null; shiftId: string | null; active: boolean };
export type Shift = { id: string; name: string; start: string; end: string; active: boolean };
export type Roster = { source: 'oa-checkin'; employees: Employee[]; shifts: Shift[] };
export type Target = { websiteId: string; serverId?: string };
export type EmployeeMapping = {
    identityAlias?: 'user-confirmed-numeric-suffix' | 'reviewed-telegram-name' | 'user-confirmed-spelling';
    reviewedTelegramName?: string; reviewedTelegramUsername?: string | null; reviewedDepartment?: string | null;
    reviewedGroupWebsiteIds?: string[];
    identityOnly?: true; reviewedAccountWebsiteIds?: string[];
    userId: string; username: string; proxyName: string; name: string; brandId: string | null; shiftId: string | null;
    groupId: string; websiteId: string; serverId: string;
    oaStart: string | null; oaEnd: string | null; groupStart: string; groupEnd: string;
};
export type SyncResult = { created: number; updated: number; skipped: number; failed: number; errors: Array<{ employeeId: string; code: string }> };
export type SyncStore = {
    validateTarget(target: Target): Promise<boolean>;
    mapEmployee(employee: Employee, shift: Shift | undefined, target: Target, mapping: EmployeeMapping | undefined): Promise<'updated' | 'skipped'>;
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const objectId = /^[0-9a-f]{24}$/i;
const time = /^([01]\d|2[0-3]):[0-5]\d$/;
const name = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= 200 && !/[\x00-\x1f]/.test(v);
const id = (v: unknown): v is string => typeof v === 'string' && uuid.test(v);
export const numericIdentityAlias = (base: string, value: string): boolean => value.trim().toLowerCase().startsWith(base.toLowerCase()) && /^\d+$/.test(value.trim().slice(base.length));
export function telegramIdentityAliases(mapping: EmployeeMapping): string[] {
    if (!name(mapping.reviewedTelegramName) || !(mapping.reviewedTelegramUsername === null || name(mapping.reviewedTelegramUsername))
        || !(mapping.reviewedDepartment === null || (typeof mapping.reviewedDepartment === 'string' && /^[a-z]+$/i.test(mapping.reviewedDepartment)))) return [];
    const match = /^([a-z]+)-([a-z][a-z0-9]*)-([a-z0-9]+)$/i.exec(mapping.reviewedTelegramName);
    if (!match) return [];
    const [, prefix, identity, tag] = match;
    const aliases = [identity, prefix + identity, ...(mapping.reviewedDepartment ? [mapping.reviewedDepartment + identity] : [])];
    // Suffix letters need independent confirmation in both Telegram fields.
    const suffix = /^\d+([a-z]{2,8})$/i.exec(tag)?.[1];
    if (suffix && new RegExp(`^${identity}[_-]?\\d+${suffix}$`, 'i').test(mapping.reviewedTelegramUsername ?? '')) aliases.push(identity + suffix);
    return aliases;
}
export function validIdentityAlias(mapping: EmployeeMapping): boolean {
    if (mapping.identityAlias === undefined) return true;
    // Human confirmation is recorded in the reviewed configuration, never inferred.
    if (mapping.identityAlias === 'user-confirmed-spelling') return true;
    if (mapping.identityAlias === 'user-confirmed-numeric-suffix') return [mapping.username,mapping.proxyName].some(value => numericIdentityAlias(mapping.name,value));
    return mapping.identityAlias === 'reviewed-telegram-name' && telegramIdentityAliases(mapping).some(alias => [mapping.username,mapping.proxyName].some(value => value.trim().toLowerCase() === alias.toLowerCase()));
}
export function aliasIdentityNames(base: string, mapping: EmployeeMapping): string[] {
    return mapping.identityAlias === 'reviewed-telegram-name' ? [...new Set([base, ...telegramIdentityAliases(mapping), mapping.username, mapping.proxyName])]
        : mapping.identityAlias === 'user-confirmed-spelling' ? [...new Set([base, mapping.username, mapping.proxyName])] : [base];
}
export const matchesIdentityNames = (names: string[], value: string): boolean => names.some(base => value.trim().toLowerCase() === base.toLowerCase() || numericIdentityAlias(base,value));
export function validGroupWebsiteReview(mapping: EmployeeMapping): boolean {
    const sites = mapping.reviewedGroupWebsiteIds;
    return sites === undefined || (Array.isArray(sites) && sites.length <= 20
        && sites.every(site => typeof site === 'string' && objectId.test(site))
        && new Set(sites.map(site => site.toLowerCase())).size === sites.length
        && !sites.some(site => site.toLowerCase() === mapping.websiteId.toLowerCase()));
}
export function validIdentityOnlyReview(mapping: EmployeeMapping): boolean {
    const sites = mapping.reviewedAccountWebsiteIds;
    if (mapping.identityOnly === undefined) return sites === undefined;
    return mapping.identityOnly === true && Array.isArray(sites) && sites.length > 0 && sites.length <= 20
        && sites.every(site => typeof site === 'string' && objectId.test(site))
        && new Set(sites.map(site => site.toLowerCase())).size === sites.length
        && sites.some(site => site.toLowerCase() === mapping.websiteId.toLowerCase());
}

export function validSyncToken(secret: string | undefined, header: string | undefined): boolean {
    if (!secret || secret.length < 32 || !header?.startsWith('Bearer ')) return false;
    return timingSafeEqual(createHash('sha256').update(secret).digest(), createHash('sha256').update(header.slice(7)).digest());
}

export function parseRoster(value: unknown): Roster {
    const v = value as Roster;
    if (!v || v.source !== 'oa-checkin' || !Array.isArray(v.employees) || !Array.isArray(v.shifts) || v.employees.length > 10000 || v.shifts.length > 1000) throw new Error('invalid_roster');
    const seen = new Set<string>();
    const employees = v.employees.map(e => {
        if (!e || !id(e.id) || !name(e.name) || (e.brandId !== null && !id(e.brandId)) || (e.shiftId !== null && !id(e.shiftId)) || typeof e.active !== 'boolean' || seen.has(e.id.toLowerCase())) throw new Error('invalid_employee');
        seen.add(e.id.toLowerCase());
        return { id: e.id.toLowerCase(), name: e.name.trim(), brandId: e.brandId?.toLowerCase() ?? null, shiftId: e.shiftId?.toLowerCase() ?? null, active: e.active };
    });
    seen.clear();
    const shifts = v.shifts.map(s => {
        if (!s || !id(s.id) || !name(s.name) || typeof s.start !== 'string' || typeof s.end !== 'string' || !time.test(s.start) || !time.test(s.end) || typeof s.active !== 'boolean' || seen.has(s.id.toLowerCase())) throw new Error('invalid_shift');
        seen.add(s.id.toLowerCase());
        return { id: s.id.toLowerCase(), name: s.name.trim(), start: s.start, end: s.end, active: s.active };
    });
    return { source: 'oa-checkin', employees, shifts };
}

export function parseTargets(raw: string | undefined): Record<string, Target> {
    const v = JSON.parse(raw ?? '{}');
    if (!v || Array.isArray(v) || typeof v !== 'object' || !Object.keys(v).length) throw new Error('sync_not_configured');
    const result: Record<string, Target> = {};
    for (const [key, t] of Object.entries(v) as Array<[string, Target]>) {
        if (!id(key) || !t || typeof t.websiteId !== 'string' || !objectId.test(t.websiteId) || (t.serverId !== undefined && (typeof t.serverId !== 'string' || !objectId.test(t.serverId)))) throw new Error('invalid_sync_targets');
        result[key.toLowerCase()] = { websiteId: t.websiteId.toLowerCase(), ...(t.serverId ? { serverId: t.serverId.toLowerCase() } : {}) };
    }
    return result;
}

export function parseMappings(raw: string | undefined): Record<string, EmployeeMapping> {
    const values = JSON.parse(raw ?? '{}');
    if (!values || Array.isArray(values) || typeof values !== 'object' || !Object.keys(values).length || Object.keys(values).length > 10000) throw new Error('invalid_sync_mappings');
    const result: Record<string, EmployeeMapping> = {};
    const users = new Set<string>();
    for (const [key, m] of Object.entries(values) as Array<[string, EmployeeMapping]>) {
        if (!id(key) || !m || !(id(m.brandId) || (m.identityOnly === true && m.brandId === null)) || (m.shiftId !== null && !id(m.shiftId)) || !name(m.name) || !name(m.username) || !name(m.proxyName)
            || ![m.userId, m.groupId, m.websiteId, m.serverId].every(v => typeof v === 'string' && objectId.test(v))
            || (m.shiftId === null ? m.oaStart !== null || m.oaEnd !== null : ![m.oaStart, m.oaEnd].every(v => typeof v === 'string' && time.test(v)))
            || ![m.groupStart, m.groupEnd].every(v => typeof v === 'string' && (v === '' || time.test(v)))
            || !validIdentityAlias(m)
            || !validGroupWebsiteReview(m)
            || !validIdentityOnlyReview(m)
            || !!m.groupStart !== !!m.groupEnd || users.has(m.userId.toLowerCase()) || Object.hasOwn(result, key.toLowerCase())) throw new Error('invalid_sync_mappings');
        users.add(m.userId.toLowerCase());
        result[key.toLowerCase()] = { ...m, ...(m.reviewedAccountWebsiteIds ? { reviewedAccountWebsiteIds: m.reviewedAccountWebsiteIds.map(site => site.toLowerCase()) } : {}), ...(m.reviewedGroupWebsiteIds ? { reviewedGroupWebsiteIds: m.reviewedGroupWebsiteIds.map(site => site.toLowerCase()) } : {}), userId: m.userId.toLowerCase(), groupId: m.groupId.toLowerCase(), websiteId: m.websiteId.toLowerCase(), serverId: m.serverId.toLowerCase(), brandId: m.brandId?.toLowerCase() ?? null, shiftId: m.shiftId?.toLowerCase() ?? null };
    }
    return result;
}

export async function syncRoster(roster: Roster, targets: Record<string, Target>, store: SyncStore, mappings: Record<string, EmployeeMapping>): Promise<SyncResult> {
    const result: SyncResult = { created: 0, updated: 0, skipped: 0, failed: 0, errors: [] };
    const shifts = new Map(roster.shifts.map(s => [s.id, s]));
    const checkedTargets = new Map<string, boolean>();
    for (const employee of roster.employees) {
        // Manual sync only processes identities that have already been reviewed.
        if (!Object.hasOwn(mappings, employee.id)) { result.skipped++; continue; }
        if (mappings[employee.id]?.identityOnly) { result.skipped++; continue; }
        if (!employee.active || !employee.brandId || !Object.hasOwn(targets, employee.brandId)) { result.skipped++; continue; }
        try {
            const mapping = mappings[employee.id];
            if (mapping?.identityAlias && roster.employees.some(other => other.id !== employee.id && other.brandId === employee.brandId
                && matchesIdentityNames(aliasIdentityNames(employee.name,mapping),other.name))) throw new Error('account_conflict');
            const sourceShift = shifts.get(employee.shiftId ?? '');
            if (employee.shiftId && !sourceShift?.active) throw new Error('shift_unavailable');
            const target = targets[employee.brandId];
            if (!checkedTargets.has(employee.brandId)) checkedTargets.set(employee.brandId, await store.validateTarget(target));
            if (!checkedTargets.get(employee.brandId)) throw new Error('target_unavailable');
            const action = await store.mapEmployee(employee, sourceShift, target, mappings[employee.id]);
            result[action]++;
        } catch (error) {
            result.failed++;
            const code = error instanceof Error && ['shift_unavailable', 'target_unavailable', 'account_conflict', 'group_conflict'].includes(error.message) ? error.message : 'sync_write_failed';
            if (result.errors.length < 100) result.errors.push({ employeeId: employee.id, code });
        }
    }
    return result;
}
