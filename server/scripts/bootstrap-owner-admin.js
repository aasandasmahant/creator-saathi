"use strict";
if (process.env.OWNER_ADMIN_BOOTSTRAP_ENABLED !== "true") {
  console.error("Blocked: enable OWNER_ADMIN_BOOTSTRAP_ENABLED=true for this one-time operation.");
  process.exit(1);
}
const email=String(process.argv[2]||"").trim().toLowerCase();
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || process.argv[3] !== "--confirm") {
  console.error("Usage: OWNER_ADMIN_BOOTSTRAP_ENABLED=true npm run admin:bootstrap-owner -- user@example.com --confirm");
  process.exit(1);
}
const {db,close}=require("../src/config/database");
try {
  db.exec("BEGIN IMMEDIATE");
  try {
    if (db.prepare("SELECT id FROM users WHERE role='owner_admin' LIMIT 1").get())
      throw new Error("An Owner Admin already exists; bootstrap is locked.");
    const user=db.prepare("SELECT id,email,status FROM users WHERE email=?").get(email);
    if (!user) throw new Error("Register the target account before bootstrap.");
    if (user.status!=="active") throw new Error("Target account must be active.");
    db.prepare("UPDATE users SET role='owner_admin',updated_at=CURRENT_TIMESTAMP WHERE id=?").run(user.id);
    db.prepare("INSERT INTO admin_audit_logs (admin_user_id,action,details) VALUES (?,?,?)")
      .run(user.id,"owner_admin.bootstrap",JSON.stringify({email:user.email}));
    db.exec("COMMIT");
    console.log("SUCCESS: Owner Admin configured for "+user.email);
  } catch(e) { db.exec("ROLLBACK"); throw e; }
} catch(e) { console.error("FAILED: "+e.message); process.exitCode=1; }
finally { close(); }
