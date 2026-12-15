function notFound(req, res) {
  res.status(404).json({
    success: false,
    message: "API route not found"
  });
}

function errorHandler(err, req, res, next) {
  console.error(err.stack || err.message);

  if (res.headersSent) {
    return next(err);
  }

  res.status(err.status || 500).json({
    success: false,
    message: process.env.NODE_ENV === "production"
      ? "Internal server error"
      : err.message
  });
}

module.exports = { notFound, errorHandler };
