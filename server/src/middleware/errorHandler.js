"use strict";

function notFound(req, res) {
  res.status(404).json({
    success: false,
    message: "API route not found"
  });
}

function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  const knownStatus = Number.isInteger(err.status) && err.status >= 400 && err.status < 600
    ? err.status
    : 500;

  if (knownStatus >= 500) {
    console.error(err.stack || err.message || "Unexpected server error");
  }

  let message = "Internal server error";
  if (err.type === "entity.parse.failed" || knownStatus === 400) {
    message = "Invalid request body";
  } else if (err.type === "entity.too.large" || knownStatus === 413) {
    message = "Request body is too large";
  } else if (knownStatus === 415) {
    message = "Unsupported media type";
  } else if (knownStatus === 401) {
    message = "Authentication required";
  } else if (knownStatus === 403) {
    message = "Access forbidden";
  } else if (knownStatus === 404) {
    message = "Resource not found";
  } else if (knownStatus === 409) {
    message = "Request conflicts with existing data";
  } else if (knownStatus === 422) {
    message = "Request validation failed";
  } else if (process.env.NODE_ENV !== "production" && knownStatus < 500 && err.message) {
    message = err.message;
  }

  res.status(knownStatus).json({
    success: false,
    message,
    ...(process.env.NODE_ENV !== "production" && err.code
      ? { code: err.code }
      : {})
  });
}

module.exports = { notFound, errorHandler };
