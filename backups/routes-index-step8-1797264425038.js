const express = require("express");
const router = express.Router();

router.get("/health", (req, res) => {
  res.json({
    success: true,
    application: "Creator Saathi",
    status: "running",
    timestamp: new Date().toISOString()
  });
});

module.exports = router;
