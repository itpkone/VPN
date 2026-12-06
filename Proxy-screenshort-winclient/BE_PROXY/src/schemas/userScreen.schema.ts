export const UploadUserScreenSchema = {

  consumes: ['multipart/form-data'],
  params: {
    type: 'object',
    required: ['username'],
    properties: {
      username: { type: 'string' },
    },
  },
};

export const getAllUserScreensSchema = {};

export const getScreensByUserSchema = {

  params: {
    type: 'object',
    required: ['username'],
    properties: {
      username: {
        type: 'string',
        minLength: 1,
      },
    },
  },
  querystring: {
    type: 'object',
    properties: {
      page: {
        type: 'string',
        pattern: '^[0-9]+$',
        default: '1',
      },
      limit: {
        type: 'string',
        pattern: '^[0-9]+$',
        default: '20',
      },
      startDate: {
        type: 'string',
        pattern: "^\\d{4}-\\d{2}-\\d{2}(T\\d{2}:\\d{2}(:\\d{2})?)?$",
        description: "YYYY-MM-DD or YYYY-MM-DDTHH:mm[:ss]",
      },
      endDate: {
        type: 'string',
        pattern: "^\\d{4}-\\d{2}-\\d{2}(T\\d{2}:\\d{2}(:\\d{2})?)?$",
        description: "YYYY-MM-DD or YYYY-MM-DDTHH:mm[:ss]",
      },
    },
    additionalProperties: false,
  },
};
