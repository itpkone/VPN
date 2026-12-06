export const userBodySchema = {
  type: "object",
  required: ["user"],
  additionalProperties: false,
  properties: {
    user: {
      type: "string",
      minLength: 1,
      description: "username (used as Xray client email/tag)",
    },
    uuid: {
      type: "string",
      minLength: 8,
      description: "optional — auto-generated if omitted",
    },
  },
} as const;

export const getUsersSchema = {
  querystring: {
    type: "object",
    properties: {
      page: { type: "number", minimum: 1 },
      limit: { type: "number", minimum: 1, maximum: 100 },
    },
  },
  response: {
    200: {
      type: "object",
      properties: {
        page: { type: "number" },
        limit: { type: "number" },
        total: { type: "number" },
        totalPages: { type: "number" },
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              user: { type: "string" },
              uuid: { type: "string" },
            },
            required: ["user", "uuid"],
          },
        },
        serverIp: { type: "string" },
        serverHost: { type: "string" },
        serverPort: { type: "string" },
      },
    },
  },
} as const;
