const ApiError = require('../utils/ApiError');

const validate = (schema) => (req, res, next) => {
  const { error, value } = schema.validate(
    {
      body: req.body,
      query: req.query,
      params: req.params,
    },
    { abortEarly: false, stripUnknown: true, allowUnknown: true }
  );

  if (error) {
    const details = error.details.map((item) => item.message);
    throw new ApiError(400, details[0], details);
  }

  req.body = value.body || req.body;
  req.query = value.query || req.query;
  req.params = value.params || req.params;
  next();
};

module.exports = validate;
