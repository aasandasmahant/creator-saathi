"use strict";
const express = require("express");
const { db } = require("../config/database");
const { requireAuth, requireRole } = require("../middleware/auth");
const router = express.Router();
const adminOnly = [requireAuth, requireRole("owner_admin", "admin")];
const ownerOnly = [requireAuth, requireRole("owner_admin")];
const assignableRoles = new Set(["user", "creator", "admin"]);
function audit(actorId, action, targetId, details = {}) {
  db.prepare("INSERT INTO admin_audit_logs (admin_user_id, action, details) VALUES (?, ?, ?)")
    .run(actorId, action, JSON.stringify({ targetUserId: targetId, ...details }));
}
router.get("/me", ...adminOnly, (req, res) => res.json({
  success: true, admin: req.user,
  permissions: req.user.role === "owner_admin"
    ? ["admin:read", "users:read", "users:manage", "roles:manage"]
    : ["admin:read", "users:read"]
}));
router.get("/overview", ...adminOnly, (req, res, next) => {
  try {
    const count = sql => db.prepare(sql).get().count;
    res.json({ success: true, overview: {
      users: count("SELECT COUNT(*) AS count FROM users"),
      activeUsers: count("SELECT COUNT(*) AS count FROM users WHERE status='active'"),
      creators: count("SELECT COUNT(*) AS count FROM users WHERE role='creator'"),
      pendingPayments: count("SELECT COUNT(*) AS count FROM payments WHERE status='pending'")
    }});
  } catch (error) { next(error); }
});
router.get("/users", ...adminOnly, (req, res, next) => {
  try {
    const rawPage = String(req.query.page ?? "1"), rawLimit = String(req.query.limit ?? "20");
    if (!/^[0-9]+$/.test(rawPage) || !/^[0-9]+$/.test(rawLimit))
      return res.status(422).json({ success: false, message: "Page and limit must be positive integers" });
    const page = Number(rawPage), limit = Number(rawLimit);
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100)
      return res.status(422).json({ success: false, message: "Page must be positive and limit must be between 1 and 100" });
    const total = db.prepare("SELECT COUNT(*) AS count FROM users").get().count;
    const users = db.prepare("SELECT id,name,email,role,status,created_at FROM users ORDER BY id DESC LIMIT ? OFFSET ?")
      .all(limit, (page - 1) * limit);
    res.json({ success: true, users, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) { next(error); }
});
router.patch("/users/:id/role", ...ownerOnly, (req, res, next) => {
  try {
    const id = Number(req.params.id), role = req.body?.role;
    if (!Number.isSafeInteger(id) || id < 1 || !assignableRoles.has(role))
      return res.status(422).json({ success: false, message: "Invalid user id or assignable role" });
    if (id === req.user.id) return res.status(409).json({ success: false, message: "You cannot change your own role" });
    const target = db.prepare("SELECT id,role FROM users WHERE id=?").get(id);
    if (!target) return res.status(404).json({ success: false, message: "User not found" });
    if (target.role === "owner_admin") return res.status(409).json({ success: false, message: "Owner Admin role is protected" });
    db.prepare("UPDATE users SET role=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").run(role,id);
    audit(req.user.id,"user.role.updated",id,{from:target.role,to:role});
    res.json({ success: true, user: { id, role } });
  } catch (error) { next(error); }
});
router.patch("/users/:id/status", ...ownerOnly, (req, res, next) => {
  try {
    const id = Number(req.params.id), status = req.body?.status;
    if (!Number.isSafeInteger(id) || id < 1 || !["active","suspended"].includes(status))
      return res.status(422).json({ success: false, message: "Status must be active or suspended" });
    if (id === req.user.id) return res.status(409).json({ success: false, message: "You cannot change your own account status" });
    const target = db.prepare("SELECT id,role,status FROM users WHERE id=?").get(id);
    if (!target) return res.status(404).json({ success: false, message: "User not found" });
    if (target.role === "owner_admin") return res.status(409).json({ success: false, message: "Owner Admin account is protected" });
    db.prepare("UPDATE users SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").run(status,id);
    audit(req.user.id,"user.status.updated",id,{from:target.status,to:status});
    res.json({ success: true, user: { id, status } });
  } catch (error) { next(error); }
});
module.exports = router;
