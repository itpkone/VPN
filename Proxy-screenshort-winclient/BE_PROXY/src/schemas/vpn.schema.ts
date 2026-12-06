export const createClientSchema = {
  querystring: {
    type: 'object',
    required: ['username'],
    properties: {
      username: { type: 'string', minLength: 3 },
    },
  },
};