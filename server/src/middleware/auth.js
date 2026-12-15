function requireAuth(req, res, next) {
  return res.status(401).json({
    success: false,
    message: "Authentication required"
  });
}

module.exports = { requireAuth };
