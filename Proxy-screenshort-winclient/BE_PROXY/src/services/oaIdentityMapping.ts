import { readFile, stat } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { parseMappings } from './oaSync.service';

// undefined retains normal website authorization; true/false is an explicit identity-only decision.
export async function reviewedIdentityAccess(source: { id: string; name: string; brandId: string | null }, account: any): Promise<boolean | undefined> {
    const path = process.env.OA_SYNC_MAPPINGS_FILE;
    let raw = process.env.OA_SYNC_MAPPINGS;
    if (path) {
        if (raw || !isAbsolute(path) || (await stat(path)).size > 5 * 1024 * 1024) throw new Error('invalid_mapping_file');
        raw = await readFile(path, 'utf8');
    }
    if (!raw) return undefined;
    if (Buffer.byteLength(raw) > 5 * 1024 * 1024) throw new Error('invalid_mapping_file');
    const mapping = parseMappings(raw)[source.id.toLowerCase()];
    if (!mapping?.identityOnly) return undefined;
    const sameId = (a: unknown, b: string) => String(a ?? '').toLowerCase() === b.toLowerCase();
    return mapping.name === source.name && mapping.brandId === (source.brandId?.toLowerCase() ?? null)
        && !!account && account.role === 'user' && sameId(account._id,mapping.userId)
        && account.oaEmployeeId === source.id.toLowerCase() && account.username === mapping.username && account.name === mapping.proxyName
        && sameId(account.group_id,mapping.groupId) && Array.isArray(account.websites)
        && JSON.stringify(account.websites.map((site: unknown) => String(site).toLowerCase()).sort()) === JSON.stringify([...mapping.reviewedAccountWebsiteIds!].sort());
}
