import { isIP } from 'node:net';

/** Forwarded identity is trusted only from explicitly configured proxy networks. */
export function trustedProxies(value = process.env.TRUSTED_PROXY_CIDRS): false | string[] {
    if (!value?.trim()) return false;
    const invalid = () => new Error('TRUSTED_PROXY_CIDRS must contain explicit proxy IP addresses or CIDRs');
    if (value.length > 4096) throw invalid();
    const entries = value.split(',').map(entry => entry.trim());
    if (entries.length > 64) throw invalid();
    for (const entry of entries) {
        const [address, prefix, extra] = entry.split('/');
        const family = isIP(address);
        if (!family || extra !== undefined) throw invalid();
        if (prefix !== undefined && (!/^\d{1,3}$/.test(prefix) || Number(prefix) < 1 ||
            Number(prefix) > (family === 4 ? 32 : 128))) throw invalid();
    }
    return [...new Set(entries)];
}
