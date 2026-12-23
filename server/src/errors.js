const { ZodError } = require('zod');

// an error we expect, with a status and code from the API design
class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

// every error reply has the same shape
function errorHandler(err, req, res, next) {
  if (err.type === 'entity.parse.failed') {
    err = new ApiError(400, 'BAD_JSON', 'Body is not valid JSON');
  }

  if (err instanceof ZodError) {
    const details = err.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
    err = new ApiError(400, 'VALIDATION_ERROR', 'Invalid input', details);
  }

  if (!(err instanceof ApiError)) {
    console.error(err);
    err = new ApiError(500, 'SERVER_ERROR', 'Something went wrong. Please try again');
  }
  res.status(err.status).json({
    error: { code: err.code, message: err.message, details: err.details },
  });
}

module.exports = { ApiError, errorHandler };