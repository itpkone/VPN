import { docWithinScope, AuthScope } from './scope';

/** Explicit public fields for Admin account responses. Never serialize credentials. */
export function adminUserDto(user: any, auth?: AuthScope): any {
    if (!user) return user;
    const value = typeof user.toObject === 'function' ? user.toObject() : user;
    const fields = ['_id', 'username', 'name', 'role', 'websites', 'group_id', 'status', 'isConnected',
        'start_time', 'end_time', 'createdAt', 'updatedAt', 'totpEnabled', 'totpEnrolled'];
    const result = Object.fromEntries(fields.filter(key => value[key] !== undefined).map(key => [key, value[key]]));
    if (auth && result.group_id && Array.isArray(result.group_id.websites) && !docWithinScope(auth, result.group_id.websites)) result.group_id = null;
    if (auth?.role === 'it-hardware' && result.group_id && typeof result.group_id.name === 'string') {
        const group = result.group_id;
        result.group_id = Object.fromEntries(['_id', 'name', 'start_time', 'end_time', 'websites']
            .filter(key => group[key] !== undefined).map(key => [key, group[key]]));
    }
    return result;
}
