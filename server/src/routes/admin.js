"use strict";

const express = require("express");
const { db } = require("../config/database");
const { requireAuth, requireRole } = require("../middleware/auth");

const router = express.Router();
const adminOnly = [requireAuth, requireRole("owner_admin", "admin")];

router.get("/overview", ...adminOnly, (req, res, next) => {
  try {
    const users = db.prepare("SELECT COUNT(*) AS count FROM users").get().count;
    const activeUsers = db.prepare("SELECT COUNT(*) AS count FROM users WHERE status = 'active'").get().count;
    const creators = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'creator'").get().count;
    const pendingPayments = db.prepare("SELECT COUNT(*) AS count FROM payments WHERE status = 'pending'").get().count;

    res.json({
      success: true,
      overview: { users, activeUsers, creators, pendingPayments }
    });
  } catch (error) {
    next(error);
  }
});

router.get("/users", ...adminOnly, (req, res, next) => {
  try {
    const rawPage = req.query.page === undefined ? "1" : String(req.query.page);
    const rawLimit = req.query.limit === undefined ? "20" : String(req.query.limit);
    if (!/^[0-9]+$/.test(rawPage) || !/^[0-9]+$/.test(rawLimit)) {
      return res.status(422).json({ success: false, message: "Page and limit must be positive integers" });
    }

    const page = Number(rawPage);
    const limit = Number(rawLimit);
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      return res.status(422).json({ success: false, message: "Page must be positive and limit must be between 1 and 100" });
    }

    const total = db.prepare("SELECT COUNT(*) AS count FROM users").get().count;
    const users = db.prepare(
      "SELECT id, name, email, role, status, created_at FROM users ORDER BY id DESC LIMIT ? OFFSET ?"
    ).all(limit, (page - 1) * limit);

    res.json({
      success: true,
      users,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) }
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
