import { Schema, model } from 'mongoose';
import { UserModel } from '../models/user.model';
import { GroupModel } from '../models/group.model';
import { WebsiteModel } from '../models/website.model';
import type { SyncStore } from './oaSync.service';
import { validIdentityAlias, aliasIdentityNames, validGroupWebsiteReview } from './oaSync.service';
import Server from '../models/server.model';

// Durable mutex: no expiry that could allow two live imports to overlap.
// After a process crash an operator must clear busy only after confirming no importer is running.
export const OaSyncLock = model('OaSyncLock', new Schema({ _id: String, busy: Boolean, startedAt: Date }), 'OaSyncLock');
const allowedSites = new Set(['jun88', '789bet', '88okpay']);

// Deployment must not build indexes against a busy database. Prepare them separately
// before enabling mapping, and refuse imports until the employee constraint exists.
export async function syncIndexesReady(): Promise<boolean> {
    try {
        const specs = [[UserModel.collection, 'oaEmployeeId']] as const;
        for (const [collection, field] of specs) {
            const indexes = await collection.listIndexes().toArray();
            if (!indexes.some(index => index.unique === true && Object.keys(index.key).length === 1 && index.key[field] === 1
                && JSON.stringify(index.partialFilterExpression) === JSON.stringify({ [field]: { $type: 'string' } }))) return false;
        }
        return true;
    } catch { return false; }
}

export const mongoSyncStore: SyncStore = {
    async validateTarget(target) {
        const site = await WebsiteModel.findById(target.websiteId).exec();
        return !!site && allowedSites.has(site.name.trim().toLowerCase());
    },
    async mapEmployee(employee, shift, target, mapping) {
        if (mapping?.identityOnly) return 'skipped';
        // Reviewed IDs select the account. Never infer identity or create a replacement.
        const sameId = (a: unknown, b: string) => String(a ?? '').toLowerCase() === b.toLowerCase();
        const containsSite = (sites: unknown[] | null | undefined) => !!sites?.some(s => sameId(s, target.websiteId));
        if (!mapping || mapping.brandId !== employee.brandId || mapping.name !== employee.name
            || !sameId(mapping.websiteId, target.websiteId)) throw new Error('account_conflict');
        // Source shift changes are metadata, never instructions to change VPN routing/hours.
        // Mapping shift/hour fields retain the historical review baseline only.
        if (employee.shiftId !== null && (!shift?.active || shift.id !== employee.shiftId)) throw new Error('shift_unavailable');
        const oaShift = employee.shiftId === null ? null : { id: shift!.id, name: shift!.name, start: shift!.start, end: shift!.end };
        if (!validIdentityAlias(mapping)) throw new Error('account_conflict');
        const alias = mapping.identityAlias !== undefined;
        const user = await UserModel.findById(mapping.userId).exec();
        if (!user || user.role !== 'user' || user.username !== mapping.username || user.name !== mapping.proxyName || !containsSite(user.websites)
            || !sameId(user.group_id, mapping.groupId) || (user.oaEmployeeId != null && user.oaEmployeeId !== employee.id)
            || (!alias && user.name.trim() !== employee.name && user.username.trim() !== employee.name)) throw new Error('account_conflict');
        if (alias) {
            // Only validate an explicitly reviewed, pinned account; never select a fuzzy match.
            const escaped = aliasIdentityNames(employee.name,mapping).map(value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
            const pattern = new RegExp(`^\\s*(?:${escaped})\\d*\\s*$`, 'i');
            const candidates = await UserModel.find({ websites: target.websiteId, $or: [{ name: pattern }, { username: pattern }] }).exec();
            if (candidates.length !== 1 || !sameId(candidates[0]._id,mapping.userId)) throw new Error('account_conflict');
        }
        const linked = await UserModel.findOne({ oaEmployeeId: employee.id }).exec();
        if (linked && !sameId(linked._id, mapping.userId)) throw new Error('account_conflict');
        const group = await GroupModel.findById(mapping.groupId).exec();
        // Explicit review pins an existing membership mismatch without changing routing.
        const groupSitesMatch = mapping.reviewedGroupWebsiteIds === undefined ? containsSite(group?.websites)
            : validGroupWebsiteReview(mapping) && Array.isArray(group?.websites)
                && JSON.stringify(group.websites.map(site => String(site).toLowerCase()).sort()) === JSON.stringify(mapping.reviewedGroupWebsiteIds.map(site => site.toLowerCase()).sort());
        if (!group || !groupSitesMatch || !sameId(group.server, mapping.serverId)
            || (group.start_time ?? '') !== mapping.groupStart || (group.end_time ?? '') !== mapping.groupEnd
            || !await Server.findById(mapping.serverId).exec()) throw new Error('group_conflict');
        const sameShift = oaShift === null ? user.oaShift == null : !!user.oaShift
            && user.oaShift.id === oaShift.id && user.oaShift.name === oaShift.name
            && user.oaShift.start === oaShift.start && user.oaShift.end === oaShift.end;
        if (user.oaEmployeeId === employee.id && sameShift) return 'skipped';
        // Group is deliberately read-only: shared brands and multiple routing groups
        // per OA shift are normal in production. Mapping never changes VPN policy.
        const updated = await UserModel.updateOne({
            _id: user._id, role: 'user', username: user.username, name: user.name,
            group_id: user.group_id, websites: user.websites,
            oaEmployeeId: user.oaEmployeeId ?? null,
        }, { $set: { oaEmployeeId: employee.id, oaShift } }, { upsert: false, runValidators: true, timestamps: false }).exec();
        if (!updated.matchedCount) throw new Error('account_conflict');
        return 'updated';
    },
};
