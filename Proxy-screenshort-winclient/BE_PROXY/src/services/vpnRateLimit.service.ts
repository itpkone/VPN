import { Schema, model } from 'mongoose';

const DEFAULT_CHECKS_PER_MINUTE = 600;
export const MIN_CHECKS_PER_MINUTE = 300;
export const MAX_CHECKS_PER_MINUTE = 3000;
const policyId = 'check-user';

const Policy = model('VpnRateLimitPolicy', new Schema({
    _id: { type: String, required: true },
    requestsPerMinute: { type: Number, required: true },
    revision: { type: Number, required: true },
}));

let active = { requestsPerMinute: DEFAULT_CHECKS_PER_MINUTE, revision: 0 };

export function getVpnCheckLimit(): number {
    return active.requestsPerMinute;
}

export async function loadVpnCheckLimit(): Promise<void> {
    const policy = await Policy.findById(policyId).lean();
    if (policy) active = policy;
}

export async function saveVpnCheckLimit(requestsPerMinute: number): Promise<number> {
    const saved = await Policy.findOneAndUpdate(
        { _id: policyId },
        { $set: { requestsPerMinute }, $inc: { revision: 1 } },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: false },
    ).lean().orFail();
    if (saved.revision > active.revision) active = saved;
    return active.requestsPerMinute;
}
