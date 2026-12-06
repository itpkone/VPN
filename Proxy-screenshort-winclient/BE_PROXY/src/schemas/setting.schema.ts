export const createSettingSchema = {

  body: {
    type: "object",
    required: ["interval"],
    properties: {
      interval: { type: "integer", minimum: 1, maximum: 86400 },
    },
  },
};

export const settingSchema = {};

export const updateSettingSchema = {

  params: {
    type: "object",
    required: ["id"],
    properties: { id: { type: "string" } },
  },
  body: {
    type: "object",
    properties: {
      interval: { type: "integer", minimum: 1, maximum: 86400 },
    },
  },
};

export const deleteSettingSchema = {

  params: {
    type: "object",
    required: ["id"],
    properties: { id: { type: "string" } },
  },
};
