"use strict";
const {test,before,after}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {spawnSync}=require("node:child_process");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"creator-saathi-rbac-"));
process.env.DB_PATH=path.join(dir,"test.sqlite");
process.env.JWT_SECRET=crypto.randomBytes(48).toString("hex");
process.env.NODE_ENV="test";
const {db,close}=require("../src/config/database");
const app=require("../src/app");
let server,base,ownerToken,adminToken,userToken,userId;
async function call(url,token,method="GET",body) {
 return fetch(base+url,{method,headers:{...(token?{authorization:"Bearer "+token}:{}),...(body?{"content-type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
}
async function register(name,email) {
 const r=await call("/api/auth/register",null,"POST",{name,email,password:"Test-password-123!"});
 assert.equal(r.status,201); return (await r.json()).accessToken;
}
before(async()=>{
 server=app.listen(0,"127.0.0.1"); await new Promise(r=>server.once("listening",r));
 base="http://127.0.0.1:"+server.address().port;
 ownerToken=await register("Owner Account","owner@example.test");
 adminToken=await register("Admin Account","admin@example.test");
 userToken=await register("Regular User","user@example.test");
 db.prepare("UPDATE users SET role='owner_admin' WHERE email=?").run("owner@example.test");
 db.prepare("UPDATE users SET role='admin' WHERE email=?").run("admin@example.test");
 userId=db.prepare("SELECT id FROM users WHERE email=?").get("user@example.test").id;
});
after(async()=>{if(server) await new Promise(r=>server.close(r));close();fs.rmSync(dir,{recursive:true,force:true});});
test("admin APIs require authentication",async()=>assert.equal((await call("/api/admin/overview")).status,401));
test("regular users are forbidden from admin APIs",async()=>assert.equal((await call("/api/admin/overview",userToken)).status,403));
test("admin can read overview but cannot assign roles",async()=>{
 assert.equal((await call("/api/admin/overview",adminToken)).status,200);
 assert.equal((await call("/api/admin/users/"+userId+"/role",adminToken,"PATCH",{role:"admin"})).status,403);
});
test("owner admin can assign role and action is audited",async()=>{
 assert.equal((await call("/api/admin/users/"+userId+"/role",ownerToken,"PATCH",{role:"admin"})).status,200);
 assert.equal(db.prepare("SELECT role FROM users WHERE id=?").get(userId).role,"admin");
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM admin_audit_logs WHERE action='user.role.updated'").get().n,1);
});
test("owner admin role and own account are protected",async()=>{
 const ownerId=db.prepare("SELECT id FROM users WHERE email=?").get("owner@example.test").id;
 assert.equal((await call("/api/admin/users/"+userId+"/role",ownerToken,"PATCH",{role:"owner_admin"})).status,422);
 assert.equal((await call("/api/admin/users/"+ownerId+"/status",ownerToken,"PATCH",{status:"suspended"})).status,409);
});
test("owner can suspend account and token is rejected afterwards",async()=>{
 assert.equal((await call("/api/admin/users/"+userId+"/status",ownerToken,"PATCH",{status:"suspended"})).status,200);
 assert.equal((await call("/api/auth/me",userToken)).status,401);
});
test("invalid payloads and unknown users are rejected",async()=>{
 assert.equal((await call("/api/admin/users/nope/role",ownerToken,"PATCH",{role:"admin"})).status,422);
 assert.equal((await call("/api/admin/users/999999/status",ownerToken,"PATCH",{status:"suspended"})).status,404);
});
test("Owner Admin CLI bootstrap is guarded, one-time, and functional",()=>{
 const cliDb=path.join(dir,"bootstrap.sqlite");
 const seedCode=[
  "const {db,close}=require('./src/config/database');",
  "db.prepare('INSERT INTO users (name,email,password_hash,role,status) VALUES (?,?,?,?,?)').run('First Owner','first-owner@example.test','test-hash','user','active');",
  "close();"
 ].join(" ");
 const seed=spawnSync(process.execPath,["-e",seedCode],{cwd:process.cwd(),encoding:"utf8",env:{...process.env,DB_PATH:cliDb}});
 assert.equal(seed.status,0,seed.stderr);
 const script=path.join(process.cwd(),"scripts/bootstrap-owner-admin.js");
 const args=["first-owner@example.test","--confirm"];
 const blocked=spawnSync(process.execPath,[script,...args],{cwd:process.cwd(),encoding:"utf8",env:{...process.env,DB_PATH:cliDb,OWNER_ADMIN_BOOTSTRAP_ENABLED:"false"}});
 assert.equal(blocked.status,1); assert.match(blocked.stderr,/Blocked/);
 const promoted=spawnSync(process.execPath,[script,...args],{cwd:process.cwd(),encoding:"utf8",env:{...process.env,DB_PATH:cliDb,OWNER_ADMIN_BOOTSTRAP_ENABLED:"true"}});
 assert.equal(promoted.status,0,promoted.stderr); assert.match(promoted.stdout,/SUCCESS/);
 const verifyCode=[
  "const {db,close}=require('./src/config/database');",
  "const u=db.prepare('SELECT role FROM users WHERE email=?').get('first-owner@example.test');",
  "const n=db.prepare('SELECT COUNT(*) AS n FROM admin_audit_logs WHERE action=?').get('owner_admin.bootstrap').n;",
  "console.log(JSON.stringify({role:u.role,audit:n})); close();"
 ].join(" ");
 const verify=spawnSync(process.execPath,["-e",verifyCode],{cwd:process.cwd(),encoding:"utf8",env:{...process.env,DB_PATH:cliDb}});
 assert.equal(verify.status,0,verify.stderr); assert.match(verify.stdout,/"role":"owner_admin"/); assert.match(verify.stdout,/"audit":1/);
 const second=spawnSync(process.execPath,[script,...args],{cwd:process.cwd(),encoding:"utf8",env:{...process.env,DB_PATH:cliDb,OWNER_ADMIN_BOOTSTRAP_ENABLED:"true"}});
 assert.equal(second.status,1); assert.match(second.stderr,/already exists/);
});

test("admin user directory supports safe filters and audit is owner-only",async()=>{
 const filtered=await call("/api/admin/users?q=user%40example.test&role=admin&status=suspended",adminToken);
 assert.equal(filtered.status,200);
 const result=await filtered.json();
 assert.equal(result.pagination.total,1);
 assert.equal(result.users[0].email,"user@example.test");
 assert.equal((await call("/api/admin/users?role=superuser",adminToken)).status,422);
 assert.equal((await call("/api/admin/audit",adminToken)).status,403);
 const audit=await call("/api/admin/audit",ownerToken);
 assert.equal(audit.status,200);
 assert.ok((await audit.json()).logs.length>=1);
});
