import { createHmac, timingSafeEqual } from 'crypto';
import { Schema, model } from 'mongoose';
import { UserModel } from '../models/user.model';
import { WebsiteModel } from '../models/website.model';
import { parseTargets } from './oaSync.service';
import { reviewedIdentityAccess } from './oaIdentityMapping';

export type DeleteSource = { id: string; name: string; brandId: string | null };
type Account = { id: string; username: string; name: string; websiteIds: string[]; groupId: string | null };
type Confirmation = { source: DeleteSource; account: Account | null; expires: number };
type Receipt = { _id: string; source: DeleteSource; account: Account | null; completed: boolean };
export const OaDeletionReceipt = model('OaDeletionReceipt', new Schema<Receipt>({
    _id: String, source: { type: Schema.Types.Mixed, required: true },
    account: { type: Schema.Types.Mixed, default: null }, completed: { type: Boolean, default: false },
}, { timestamps: true }), 'OaDeletionReceipt');
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const conflict = () => new Error('delete_conflict');
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const canonical = (source: DeleteSource): DeleteSource => ({ id: source.id.toLowerCase(), name: source.name, brandId: source.brandId?.toLowerCase() ?? null });
const snapshot = (u: any): Account => ({ id: String(u._id), username: u.username, name: u.name,
    websiteIds: (u.websites ?? []).map(String), groupId: u.group_id ? String(u.group_id) : null });
export function validDeleteSource(v: any): v is DeleteSource {
    return !!v && uuid.test(v.id ?? '') && typeof v.name === 'string' && !!v.name.trim() && v.name.length <= 200
        && !/[\x00-\x1f]/.test(v.name) && (v.brandId === null || uuid.test(v.brandId ?? ''));
}
function signature(body: string, secret: string) { return createHmac('sha256', secret).update('oa-delete:' + body).digest(); }
export function verifyConfirmation(token: string, secret: string, now = Date.now()): Confirmation {
    try {
        if (typeof token !== 'string' || token.length > 8000) throw conflict();
        const parts = token.split('.'); if (parts.length !== 2) throw conflict();
        const sig = Buffer.from(parts[1], 'base64url'), expected = signature(parts[0], secret);
        if (sig.length !== expected.length || !timingSafeEqual(sig, expected)) throw conflict();
        const value = JSON.parse(Buffer.from(parts[0], 'base64url').toString()) as Confirmation;
        if (!validDeleteSource(value.source) || !Number.isFinite(value.expires) || value.expires <= now) throw conflict();
        return value;
    } catch { throw conflict(); }
}
async function authorizeCurrent(source: DeleteSource, current: any) {
    const identityAccess = await reviewedIdentityAccess(source,current);
    if (identityAccess === false || current.role !== 'user') throw conflict();
    if (identityAccess === true) return;
    const target = source.brandId ? parseTargets(process.env.OA_SYNC_TARGETS)[source.brandId] : undefined;
    if (!target || !current.websites?.some((id: unknown) => String(id) === target.websiteId)) throw conflict();
    const site = await WebsiteModel.findById(target.websiteId).exec();
    if (!site || !['jun88', '789bet', '88okpay'].includes(site.name.trim().toLowerCase())) throw conflict();
}
async function resolve(source: DeleteSource) {
    const receipt = await OaDeletionReceipt.findById(source.id).exec();
    const linked = await UserModel.find({ oaEmployeeId: source.id }).limit(2).exec();
    if (linked.length > 1) throw conflict();
    if (receipt) {
        if (!equal(receipt.source, source)) throw conflict();
        const current = receipt.account ? await UserModel.findById(receipt.account.id).exec() : null;
        if (receipt.completed && (current || linked.length)) throw conflict();
        if (linked.length && (!receipt.account || String(linked[0]._id) !== receipt.account.id)) throw conflict();
        if (current && (current.role !== 'user' || current.oaEmployeeId !== source.id || !equal(snapshot(current), receipt.account))) throw conflict();
        if (current) await authorizeCurrent(source,current);
        return { receipt, account: receipt.account, current };
    }
    const current = linked[0];
    if (!current) return { receipt: null, account: null, current: null };
    await authorizeCurrent(source,current);
    return { receipt: null, account: snapshot(current), current };
}
export async function previewDeletion(source: DeleteSource, secret: string) {
    source = canonical(source);
    const { account } = await resolve(source);
    const body = Buffer.from(JSON.stringify({ source, account, expires: Date.now() + 10 * 60_000 })).toString('base64url');
    return { account, confirmationToken: body + '.' + signature(body, secret).toString('base64url') };
}
// Caller holds the same durable mutex as roster sync. No name fallback, Group write or Xray restart.
export async function executeDeletion(source: DeleteSource, token: string, secret: string) {
    source = canonical(source);
    const confirmed = verifyConfirmation(token, secret);
    if (!equal(confirmed.source, source)) throw conflict();
    const { receipt, account, current } = await resolve(source);
    if (!equal(confirmed.account, account)) throw conflict();
    if (!receipt) await OaDeletionReceipt.create({ _id: source.id, source, account, completed: false });
    if (current && account) {
        const deleted = await UserModel.deleteOne({ _id: account.id, oaEmployeeId: source.id, role: 'user',
            username: account.username, name: account.name, websites: account.websiteIds, group_id: account.groupId }).exec();
        if (deleted.deletedCount !== 1) {
            // A definite CAS miss did not delete anything. Permit a fresh preview;
            // retain receipts on thrown/uncertain DB failures and on older attempts.
            if (!receipt) await OaDeletionReceipt.deleteOne({ _id: source.id, completed: false }).exec();
            throw conflict();
        }
    }
    if (!receipt?.completed) await OaDeletionReceipt.updateOne({ _id: source.id }, { $set: { completed: true } }).exec();
    return { ok: true as const, accountId: account?.id ?? null, username: account?.username ?? null };
}
