import crypto from 'crypto';
import { authenticator } from 'otplib';

/**
 * TOTP (Google Authenticator) helpers.
 *
 * - Secrets are stored ENCRYPTED at rest (AES-256-GCM). The key is derived from
 *   TOTP_ENC_KEY if set, else from JWT_SECRET, so no new env var is strictly
 *   required to deploy. Rotating the key invalidates existing secrets (users
 *   re-enroll) — acceptable, admin can Reset OTP.
 * - `window: 1` tolerates ±1 30s step for phone clock skew.
 * - A per-account time-step replay guard (see totpLastStep) and a per-username
 *   failed-attempt lockout below add brute-force / replay protection on top of
 *   the route-level rate limit.
 */

authenticator.options = { window: 1, step: 30, digits: 6 };

const ISSUER = 'OK-Proxy VPN';

function encKey(): Buffer {
    const material = process.env.TOTP_ENC_KEY || process.env.JWT_SECRET || 'ok-proxy-totp-fallback-key';
    return crypto.createHash('sha256').update(material).digest(); // 32 bytes
}

/** Fresh base32 secret for a new enrollment. */
export function generateTotpSecret(): string {
    return authenticator.generateSecret(); // base32
}

/** otpauth:// URI the Win_client renders as a QR for Google Authenticator. */
export function buildOtpauthUri(username: string, secret: string): string {
    return authenticator.keyuri(username, ISSUER, secret);
}

/**
 * Verify a 6-digit code. Returns the matched TOTP time-step on success (for the
 * replay guard) or null on failure. Uses otplib checkDelta to learn which step
 * (current / -1 / +1) matched, so callers can reject re-use of that same step.
 */
export function verifyTotp(secret: string, token: string): number | null {
    const code = (token || '').replace(/\s+/g, '');
    if (!/^\d{6}$/.test(code)) return null;
    let delta: number | null;
    try {
        delta = authenticator.checkDelta(code, secret); // -1 | 0 | 1 | null
    } catch {
        return null;
    }
    if (delta === null || delta === undefined) return null;
    const currentStep = Math.floor(Date.now() / 1000 / 30);
    return currentStep + delta;
}

// ─── AES-256-GCM encryption at rest ────────────────────────────────────────
const ENC_PREFIX = 'v1:';

export function encryptSecret(plain: string): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', encKey(), iv);
    const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return ENC_PREFIX + [iv.toString('base64'), tag.toString('base64'), ct.toString('base64')].join(':');
}

export function decryptSecret(stored: string): string {
    if (!stored) return '';
    if (!stored.startsWith(ENC_PREFIX)) return stored; // legacy/plain fallback
    const [, ivB64, tagB64, ctB64] = stored.split(':');
    const decipher = crypto.createDecipheriv('aes-256-gcm', encKey(), Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64')), decipher.final()]).toString('utf8');
}

// ─── Per-username brute-force lockout (in-memory) ──────────────────────────
// Defence in depth on top of the route rate limit: after MAX_FAILS wrong codes
// the account's OTP checks are refused for LOCK_MS. Cleared on a correct code.
const MAX_FAILS = 5;
const LOCK_MS = 5 * 60_000;
const fails = new Map<string, { count: number; until: number }>();

export function isLockedOut(username: string): boolean {
    const e = fails.get(username);
    if (!e) return false;
    if (Date.now() > e.until) { fails.delete(username); return false; }
    return e.count >= MAX_FAILS;
}

export function recordFail(username: string): void {
    const e = fails.get(username) ?? { count: 0, until: 0 };
    e.count += 1;
    e.until = Date.now() + LOCK_MS;
    fails.set(username, e);
}

export function clearFails(username: string): void {
    fails.delete(username);
}
