const id = { type: 'string', pattern: '^[a-fA-F0-9]{24}$' };
const time = { anyOf: [{ type: 'null' }, { type: 'string', pattern: '^$|^([01][0-9]|2[0-3]):[0-5][0-9]$' }] };
const properties = {
    username: { type: 'string', minLength: 1, maxLength: 128 },
    name: { type: 'string', minLength: 1, maxLength: 200 },
    password: { type: 'string', minLength: 1, maxLength: 1024 },
    role: { type: 'string', enum: ['user', 'trainer', 'leader', 'manager', 'oa', 'it-hardware', 'dev'] },
    websiteIds: { type: 'array', items: id, uniqueItems: true },
    group_id: { anyOf: [id, { type: 'null' }, { type: 'string', maxLength: 0 }] },
    start_time: time, end_time: time, status: { type: 'boolean' }, isConnected: { type: 'boolean' },
    totpEnabled: { type: 'boolean' }, ip: { anyOf: [{ type: 'string' }, { type: 'null' }] },
};
export const createAdminUserSchema = { body: { type: 'object', required: ['username', 'name', 'password'], properties } };
export const updateAdminUserSchema = { body: { type: 'object', properties } };
