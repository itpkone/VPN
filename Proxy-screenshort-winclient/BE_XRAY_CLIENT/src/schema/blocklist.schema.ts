export const addDomainsSchema = {
  body: {
    type: "object",
    required: ["domains"],
    additionalProperties: false,
    properties: {
      domains: {
        type: "array",
        items: { type: "string", minLength: 1 },
        minItems: 1,
        description: "List of domains to block, e.g. ['youtube.com', 'facebook.com']",
      },
    },
  },
} as const;

// PUT /blocklist — allow empty array to clear all
export const setDomainsSchema = {
  body: {
    type: "object",
    required: ["domains"],
    additionalProperties: false,
    properties: {
      domains: {
        type: "array",
        items: { type: "string", minLength: 1 },
        minItems: 0,
        description: "Replace blocklist (empty array = clear all)",
      },
    },
  },
} as const;

export const removeDomainsSchema = {
  body: {
    type: "object",
    required: ["domains"],
    additionalProperties: false,
    properties: {
      domains: {
        type: "array",
        items: { type: "string", minLength: 1 },
        minItems: 1,
        description: "List of domains to unblock",
      },
    },
  },
} as const;

export const getBlocklistSchema = {
  response: {
    200: {
      type: "object",
      properties: {
        total: { type: "number" },
        domains: {
          type: "array",
          items: { type: "string" },
        },
      },
    },
  },
} as const;
