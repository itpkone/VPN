import { GroupDocument } from '../models/group.model';
import { UserDocument } from '../models/user.model';
import { getBangkokNow } from './time';

function parseTimeToMinutes(time: string): number {
    const [h, m] = time.split(':').map(Number);
    return h * 60 + m;
}

/**
 * Is the user currently within their shift window?
 *
 * - Prefers group's start_time / end_time over user's own (if user has a group).
 * - Supports overnight shifts (e.g. 22:00 → 06:00 → wraps midnight).
 * - `bufferMinutes` widens the window on both sides. 5 min by default lets
 *   users connect 5 min before the shift (warm-up) and stay connected
 *   5 min after (wrap-up), matching the ops-team spec.
 *
 * Returns `true` if currently allowed to connect.
 */
export function isWithinWorkingHours(
    user: UserDocument,
    bufferMinutes: number = 5
): boolean {
    const group = user.group_id as GroupDocument | null | undefined;

    // Prefer group time if exists, else fallback to user's
    const startRaw = (group && typeof (group as any) === 'object')
        ? (group.start_time ?? null)
        : (user.start_time ?? null);

    const endRaw = (group && typeof (group as any) === 'object')
        ? (group.end_time ?? null)
        : (user.end_time ?? null);

    const startStr = typeof startRaw === 'string' ? startRaw.trim() : '';
    const endStr = typeof endRaw === 'string' ? endRaw.trim() : '';

    // no start & end => connect anytime
    if (!startStr && !endStr) return true;

    // only one exists => OFF (misconfigured group — fail closed)
    if (!startStr || !endStr) return false;

    const rawStart = parseTimeToMinutes(startStr);
    const rawEnd = parseTimeToMinutes(endStr);

    // Widen the window by buffer minutes on each side.
    // Mod 1440 to handle buffer crossing midnight.
    const DAY = 24 * 60;
    const start = ((rawStart - bufferMinutes) % DAY + DAY) % DAY;
    const end = (rawEnd + bufferMinutes) % DAY;

    const nowBkk = getBangkokNow();
    const current = nowBkk.getHours() * 60 + nowBkk.getMinutes();

    // Non-wrapping: start ≤ end
    if (start <= end) {
        return current >= start && current <= end;
    }
    // Wrapping past midnight (e.g. 22:00→06:00)
    return current >= start || current <= end;
}


export function unwrapArray<T = any>(input: any, maxDepth = 5): T[] {
  let cur = input;

  for (let i = 0; i < maxDepth; i++) {
    if (Array.isArray(cur)) return cur;

    if (cur && typeof cur === "object" && "data" in cur) {
      cur = (cur as any).data;
      continue;
    }

    break;
  }

  return [];
}
