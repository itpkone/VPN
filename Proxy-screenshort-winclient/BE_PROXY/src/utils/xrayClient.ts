import axios, { AxiosRequestConfig, AxiosResponse } from 'axios';
import { env } from '../env';

const DEFAULT_TIMEOUT = 10_000;
const RETRY_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [0, 500, 1500];

export interface XrayUserResponse {
    user: string;
    uuid: string;
    url: string;
}

function delay(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function callXray<T>(
    method: 'get' | 'post' | 'put' | 'delete',
    xrayApiUrl: string,
    path: string,
    body?: unknown
): Promise<AxiosResponse<T>> {
    const config: AxiosRequestConfig = {
        timeout: DEFAULT_TIMEOUT,
        headers: env.XRAY_API_KEY ? { 'x-api-key': env.XRAY_API_KEY } : {},
    };

    const url = `${xrayApiUrl}${path}`;

    let lastError: unknown;
    for (let attempt = 0; attempt < RETRY_ATTEMPTS; attempt++) {
        if (RETRY_DELAYS_MS[attempt] > 0) await delay(RETRY_DELAYS_MS[attempt]);

        try {
            if (method === 'get') return await axios.get<T>(url, config);
            if (method === 'delete') return await axios.delete<T>(url, config);
            return await axios[method]<T>(url, body, config);
        } catch (err: any) {
            lastError = err;
            const status = err?.response?.status;
            // 4xx = config error, not transient — fail fast
            if (status && status >= 400 && status < 500) break;
        }
    }
    throw lastError;
}

/**
 * Get or create a VLESS user on a BE_XRAY_CLIENT server and return the share URL.
 * BE_XRAY_CLIENT generates the UUID — we don't need to supply/remember it here.
 */
export async function syncUserToXray(
    xrayApiUrl: string,
    username: string
): Promise<string> {
    const res = await callXray<XrayUserResponse>(
        'post',
        xrayApiUrl,
        `/users/${encodeURIComponent(username)}`,
        { user: username }
    );
    return res.data?.url || '';
}

/**
 * Remove a user from an Xray server. Used when disabling/deleting users
 * so their UUID stops being accepted on the VLESS inbound.
 */
export async function removeUserFromXray(
    xrayApiUrl: string,
    username: string
): Promise<void> {
    await callXray<unknown>(
        'delete',
        xrayApiUrl,
        `/users/${encodeURIComponent(username)}`
    );
}

// ─── Blocklist sync ───────────────────────────────────────────────
//
// BE_PROXY owns the canonical blocklist (BlockedDomainModel). Each Xray
// server also keeps a local copy in BE_XRAY_CLIENT's BlocklistModel which
// feeds Xray's routing.rules → blackhole outbound. These must stay in sync,
// otherwise admins add domains to the master list but users can still reach
// them because Xray never got the update.
//
// Strategy: on every master-list mutation (add/delete/clear), BE_PROXY pushes
// the full list to EACH server via PUT /blocklist (authoritative set). BE_XRAY_CLIENT
// restarts Xray with new routing rules — takes ~1-2s per server, runs in
// parallel so total sync time stays low regardless of fleet size.

export interface BlocklistSyncResult {
    xrayApiUrl: string;
    ok: boolean;
    error?: string;
}

/**
 * Push a full blocklist (authoritative snapshot) to ONE Xray server.
 * Uses PUT semantics — the server replaces its entire list with the payload.
 */
export async function syncBlocklistToXray(
    xrayApiUrl: string,
    domains: string[]
): Promise<void> {
    await callXray<unknown>('put', xrayApiUrl, '/blocklist', { domains });
}

/**
 * Push blocklist to EVERY server in parallel. One server being down should
 * not block others — we collect per-server results and surface failures so
 * the caller can decide how to report (retry, log-and-continue, etc.).
 *
 * IMPORTANT: this triggers a systemctl restart on each server (1-2s Xray
 * downtime per server). Run asynchronously from the admin request or the
 * UI will feel slow for multi-server fleets.
 */
export async function syncBlocklistToAllServers(
    xrayApiUrls: string[],
    domains: string[]
): Promise<BlocklistSyncResult[]> {
    const urls = xrayApiUrls.filter(u => typeof u === 'string' && u.length > 0);
    if (urls.length === 0) return [];

    const results = await Promise.allSettled(
        urls.map(async (xrayApiUrl) => {
            await syncBlocklistToXray(xrayApiUrl, domains);
            return { xrayApiUrl, ok: true as const };
        })
    );

    return results.map((r, i) =>
        r.status === 'fulfilled'
            ? r.value
            : { xrayApiUrl: urls[i], ok: false, error: String((r.reason as any)?.message ?? r.reason) }
    );
}
