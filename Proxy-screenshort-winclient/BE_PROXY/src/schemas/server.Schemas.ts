// schemas/serverSchemas.ts

// GET /servers
export const getAllServersSchema = {
  description: 'Get all VPN servers',
  tags: ['Server'],
  summary: 'Get all servers',
  response: {}
};

// POST /servers
export const createServerSchema = {
  description: 'Create a new server entry',
  tags: ['Server'],
  summary: 'Create a new server',
  body: {
    type: 'object',
    required: ['name', 'domain', 'ip', 'mongoUser', 'mongoPass'],
    properties: {
      name: { type: 'string', minLength: 1 },
      domain: { type: 'string', minLength: 1 },
      ip: { type: 'string', minLength: 1 },
      port: { type: 'number', default: 8443 },
      mongoUser: { type: 'string', minLength: 1 },
      mongoPass: { type: 'string', minLength: 1 },
    },
  },
  response: {}
};

// GET /servers/:id/install-script
export const getInstallScriptSchema = {
  description: 'Generate install script for a server',
  tags: ['Server'],
  summary: 'Get install script',
  params: {
    type: 'object',
    required: ['id'],
    properties: {
      id: { type: 'string' },
    },
  },
};

// POST /servers/register
export const registerServerSchema = {
  description: 'Callback from install script to register server as online',
  tags: ['Server'],
  summary: 'Register server after install',
  body: {
    type: 'object',
    required: ['serverId', 'url'],
    properties: {
      serverId: { type: 'string' },
      url: { type: 'string' },
      status: { type: 'string', enum: ['online', 'offline'] },
    },
  },
};
