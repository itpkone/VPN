import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'crypto';
import { promisify } from 'util';
const scrypt = promisify(scryptCallback);
const PREFIX = 'scrypt$v1$';
export function isPasswordHash(value: string): boolean { return typeof value === 'string' && value.startsWith(PREFIX); }
export async function hashPassword(password: string): Promise<string> {
    if (typeof password !== 'string' || !password.length || Buffer.byteLength(password) > 1024) throw new Error('Invalid password');
    const salt = randomBytes(16).toString('hex');
    const key = await scrypt(password, salt, 64) as Buffer;
    return `${PREFIX}${salt}$${key.toString('hex')}`;
}
export async function verifyPassword(stored: string, provided: string): Promise<boolean> {
    if (typeof stored !== 'string' || typeof provided !== 'string' || !provided.length || Buffer.byteLength(provided) > 1024) return false;
    if (!isPasswordHash(stored)) {
        const a = Buffer.from(stored), b = Buffer.from(provided);
        return a.length === b.length && timingSafeEqual(a, b);
    }
    const parts = stored.split('$');
    if (parts.length !== 4 || !/^[a-f0-9]{32}$/.test(parts[2]) || !/^[a-f0-9]{128}$/.test(parts[3])) return false;
    const key = await scrypt(provided, parts[2], 64) as Buffer;
    return timingSafeEqual(key, Buffer.from(parts[3], 'hex'));
}
