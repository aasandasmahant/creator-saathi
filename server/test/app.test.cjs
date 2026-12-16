"use strict";

const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// Give this test file its own disposable database; never touch a developer's DB.
const testDbDir = fs.mkdtempSync(path.join(os.tmpdir(), "creator-saathi-db-test-"));
process.env.DB_PATH = path.join(testDbDir, "creator-saathi-test.sqlite");
process.env.NODE_ENV = "test";
process.env.JWT_SECRET ||= crypto.randomBytes(48).toString("hex");

const app = require("../src/app");
const { createRateLimiter } = require("../src/middleware/rateLimit");
const { db, close } = require("../src/config/database");

let server;
let baseUrl;
let accessToken;
const testEmail = `ci-${crypto.randomUUID()}@example.test`;
const testPassword = "SafeTestPassword-2026!";

before(async () => {
  server = await new Promise((resolve) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
  close();
  fs.rmSync(testDbDir, { recursive: true, force: true });
});

test("GET /api/health reports application and database status", async () => {
  const response = await fetch(`${baseUrl}/api/health`);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.application, "Creator Saathi");
  assert.equal(body.database.connected, true);
  assert.equal(body.database.integrity, "ok");
  assert.deepEqual(body.database.missingTables, []);
});

test("GET /api/database/status reports every required application table", async () => {
  const response = await fetch(`${baseUrl}/api/database/status`);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.database.status, "healthy");
  assert.equal(body.database.requiredTablesCount, 21);
  assert.deepEqual(body.database.missingTables, []);
});

test("SQLite enforces foreign keys and cascades creator profile deletion", () => {
  assert.equal(db.prepare("PRAGMA foreign_keys").get().foreign_keys, 1);
  const email = `cascade-${crypto.randomUUID()}@example.test`;
  const inserted = db.prepare(
    "INSERT INTO users (name,email,password_hash) VALUES (?,?,?)"
  ).run("Cascade Test", email, "test-only-hash");
  const userId = Number(inserted.lastInsertRowid);

  db.prepare(
    "INSERT INTO creator_profiles (user_id,display_name) VALUES (?,?)"
  ).run(userId, "Cascade Creator");
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM creator_profiles WHERE user_id=?").get(userId).count,
    1
  );

  db.prepare("DELETE FROM users WHERE id=?").run(userId);
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM creator_profiles WHERE user_id=?").get(userId).count,
    0
  );
});

test("unknown API routes return a consistent 404 response", async () => {
  const response = await fetch(`${baseUrl}/api/route-that-does-not-exist`);
  const body = await response.json();

  assert.equal(response.status, 404);
  assert.equal(body.success, false);
  assert.equal(body.message, "API route not found");
});

test("CORS does not grant access to an unconfigured origin", async () => {
  const response = await fetch(`${baseUrl}/api/health`, {
    headers: { Origin: "https://untrusted.invalid" }
  });

  assert.equal(response.headers.get("access-control-allow-origin"), null);
});

test("malformed JSON receives HTTP 400 without leaking a stack trace", async () => {
  const response = await fetch(`${baseUrl}/api/example`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{invalid-json"
  });
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.equal(body.success, false);
  assert.equal(body.message, "Invalid request body");
  assert.equal("stack" in body, false);
});

test("oversized JSON receives HTTP 413", async () => {
  const response = await fetch(`${baseUrl}/api/example`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ payload: "x".repeat(110 * 1024) })
  });
  const body = await response.json();

  assert.equal(response.status, 413);
  assert.equal(body.success, false);
  assert.equal(body.message, "Request body is too large");
});

test("registration creates a normal user and returns a bearer token", async () => {
  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "CI Test User", email: testEmail, password: testPassword })
  });
  const body = await response.json();

  assert.equal(response.status, 201);
  assert.equal(body.success, true);
  assert.equal(body.user.email, testEmail);
  assert.equal(body.user.role, "user");
  assert.equal(typeof body.accessToken, "string");
  assert.equal("password_hash" in body.user, false);
  accessToken = body.accessToken;
});

test("duplicate registration is rejected without creating another account", async () => {
  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "CI Test User", email: testEmail, password: testPassword })
  });
  assert.equal(response.status, 409);
});

test("login rejects an incorrect password", async () => {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: testEmail, password: "WrongPassword-2026!" })
  });
  assert.equal(response.status, 401);
});

test("login and authenticated profile return only public user fields", async () => {
  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: testEmail, password: testPassword })
  });
  const loginBody = await login.json();
  assert.equal(login.status, 200);
  assert.equal(loginBody.success, true);
  assert.equal(loginBody.user.email, testEmail);
  assert.equal("password_hash" in loginBody.user, false);

  const profile = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: `Bearer ${loginBody.accessToken}` }
  });
  const profileBody = await profile.json();
  assert.equal(profile.status, 200);
  assert.equal(profileBody.user.email, testEmail);
});

test("protected profile rejects missing and tampered bearer tokens", async () => {
  const missing = await fetch(`${baseUrl}/api/auth/me`);
  assert.equal(missing.status, 401);

  const tampered = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: `Bearer ${accessToken}tampered` }
  });
  assert.equal(tampered.status, 401);
});

test("registration enforces a minimum password length", async () => {
  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Weak User", email: `weak-${crypto.randomUUID()}@example.test`, password: "short" })
  });
  assert.equal(response.status, 422);
});

test("admin APIs enforce roles and never expose password hashes", async () => {
  const forbidden = await fetch(`${baseUrl}/api/admin/overview`, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  assert.equal(forbidden.status, 403);

  db.prepare("UPDATE users SET role = 'owner_admin' WHERE email = ?").run(testEmail);
  try {
    const overview = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    const overviewBody = await overview.json();
    assert.equal(overview.status, 200);
    assert.equal(overviewBody.success, true);
    assert.equal(typeof overviewBody.overview.users, "number");

    const users = await fetch(`${baseUrl}/api/admin/users?page=1&limit=10`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    const usersBody = await users.json();
    assert.equal(users.status, 200);
    assert.equal(usersBody.success, true);
    assert.ok(usersBody.users.some((user) => user.email === testEmail));
    assert.equal(usersBody.users.some((user) => "password_hash" in user), false);

    const invalid = await fetch(`${baseUrl}/api/admin/users?page=0&limit=1000`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    assert.equal(invalid.status, 422);
  } finally {
    db.prepare("UPDATE users SET role = 'user' WHERE email = ?").run(testEmail);
  }
});

test("admin APIs reject unauthenticated requests", async () => {
  const response = await fetch(`${baseUrl}/api/admin/users`);
  assert.equal(response.status, 401);
});


test("creator profiles, discovery and collaboration request lifecycle are authenticated", async () => {
  async function registerCreator(label) {
    const response = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: label,
        email: `${label.toLowerCase().replace(/[^a-z0-9]/g, "")}-${crypto.randomUUID()}@example.test`,
        password: testPassword
      })
    });
    assert.equal(response.status, 201);
    return (await response.json()).accessToken;
  }

  const senderToken = await registerCreator("Collab Sender");
  const receiverToken = await registerCreator("Collab Receiver");
  const auth = token => ({ Authorization: `Bearer ${token}`, "Content-Type": "application/json" });

  const senderProfile = await fetch(`${baseUrl}/api/creators/me`, {
    method: "PUT", headers: auth(senderToken),
    body: JSON.stringify({ displayName: "Sender Studio", bio: "Video creator and editor", avatarUrl: "" })
  });
  assert.equal(senderProfile.status, 200);
  assert.equal((await senderProfile.json()).profile.displayName, "Sender Studio");

  const receiverProfile = await fetch(`${baseUrl}/api/creators/me`, {
    method: "PUT", headers: auth(receiverToken),
    body: JSON.stringify({ displayName: "Receiver Studio", bio: "Music and lifestyle creator", avatarUrl: "" })
  });
  assert.equal(receiverProfile.status, 200);
  const receiverUser = db.prepare("SELECT id FROM users WHERE role = 'creator' AND email LIKE '%@example.test' ORDER BY id DESC LIMIT 1").get();

  const discovery = await fetch(`${baseUrl}/api/creators?q=Receiver&limit=10`, {
    headers: { Authorization: `Bearer ${senderToken}` }
  });
  const discoveryBody = await discovery.json();
  assert.equal(discovery.status, 200);
  assert.ok(discoveryBody.creators.some(creator => creator.displayName === "Receiver Studio"));
  assert.equal("email" in discoveryBody.creators[0], false);

  const noProfileRequest = await fetch(`${baseUrl}/api/collabs/requests`, {
    method: "POST", headers: auth(accessToken),
    body: JSON.stringify({ receiverId: Number(receiverUser.id), message: "Would you like to collaborate?" })
  });
  assert.equal(noProfileRequest.status, 403);

  const receiverId = discoveryBody.creators.find(creator => creator.displayName === "Receiver Studio").userId;
  const sent = await fetch(`${baseUrl}/api/collabs/requests`, {
    method: "POST", headers: auth(senderToken),
    body: JSON.stringify({ receiverId, message: "Would you like to collaborate on a creator project?" })
  });
  const sentBody = await sent.json();
  assert.equal(sent.status, 201);
  assert.equal(sentBody.request.status, "pending");

  const duplicate = await fetch(`${baseUrl}/api/collabs/requests`, {
    method: "POST", headers: auth(senderToken),
    body: JSON.stringify({ receiverId, message: "A second pending collaboration request." })
  });
  assert.equal(duplicate.status, 409);

  const inbox = await fetch(`${baseUrl}/api/collabs/requests?box=inbox&status=pending`, {
    headers: { Authorization: `Bearer ${receiverToken}` }
  });
  const inboxBody = await inbox.json();
  assert.equal(inbox.status, 200);
  assert.ok(inboxBody.requests.some(request => request.id === sentBody.request.id));

  const accepted = await fetch(`${baseUrl}/api/collabs/requests/${sentBody.request.id}/respond`, {
    method: "PATCH", headers: auth(receiverToken),
    body: JSON.stringify({ decision: "accepted", responseMessage: "Let's plan it." })
  });
  assert.equal(accepted.status, 200);
  assert.equal((await accepted.json()).request.status, "accepted");

  const cannotCancelAccepted = await fetch(`${baseUrl}/api/collabs/requests/${sentBody.request.id}/cancel`, {
    method: "PATCH", headers: auth(senderToken)
  });
  assert.equal(cannotCancelAccepted.status, 404);

  const senderMe = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: `Bearer ${senderToken}` }
  });
  const senderId = (await senderMe.json()).user.id;
  const selfRequest = await fetch(`${baseUrl}/api/collabs/requests`, {
    method: "POST", headers: auth(senderToken),
    body: JSON.stringify({ receiverId: senderId, message: "Trying to send a request to myself." })
  });
  assert.equal(selfRequest.status, 422);

  const secondRequest = await fetch(`${baseUrl}/api/collabs/requests`, {
    method: "POST", headers: auth(senderToken),
    body: JSON.stringify({ receiverId, message: "A second collaboration idea for a future project." })
  });
  assert.equal(secondRequest.status, 201);
  const cancelled = await fetch(`${baseUrl}/api/collabs/requests/${(await secondRequest.json()).request.id}/cancel`, {
    method: "PATCH", headers: auth(senderToken)
  });
  assert.equal(cancelled.status, 200);
});

test("collaboration APIs reject unauthenticated access and invalid decisions", async () => {
  const discovery = await fetch(`${baseUrl}/api/creators`);
  assert.equal(discovery.status, 401);

  const response = await fetch(`${baseUrl}/api/collabs/requests/not-an-id/respond`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ decision: "approved" })
  });
  assert.equal(response.status, 422);
});

test("creator dashboard summary is authenticated and reports real database counts",async()=>{const unauth=await fetch(`${baseUrl}/api/dashboard/summary`);assert.equal(unauth.status,401);const saved=await fetch(`${baseUrl}/api/creators/me`,{method:"PUT",headers:{Authorization:`Bearer ${accessToken}`,"Content-Type":"application/json"},body:JSON.stringify({displayName:"Dashboard Creator",bio:"A creator bio for dashboard tests",avatarUrl:"https://example.test/avatar.png"})});assert.equal(saved.status,200);const me=await fetch(`${baseUrl}/api/auth/me`,{headers:{Authorization:`Bearer ${accessToken}`}});const userId=(await me.json()).user.id;const post=db.prepare("INSERT INTO posts (user_id,title,content,status) VALUES (?,?,?,'published')").run(userId,"Dashboard test post","Test content");db.prepare("INSERT INTO comments (post_id,user_id,content) VALUES (?,?,?)").run(Number(post.lastInsertRowid),userId,"Test comment");const response=await fetch(`${baseUrl}/api/dashboard/summary`,{headers:{Authorization:`Bearer ${accessToken}`}});const body=await response.json();assert.equal(response.status,200);assert.equal(body.success,true);assert.equal(body.dashboard.isCreator,true);assert.equal(body.dashboard.profileCompletion,100);assert.equal(body.dashboard.publishedPosts,1);assert.equal(body.dashboard.commentsReceived,1);assert.equal(body.dashboard.followers,0);assert.equal(body.dashboard.collaborationRequests,0);assert.equal("email" in body.dashboard,false);assert.equal("password_hash" in body.dashboard,false)});


test("Step 11 Discover feed and search are authenticated, paginated and exclude drafts", async () => {
  const unauth = await fetch(`${baseUrl}/api/discover/feed`);
  assert.equal(unauth.status, 401);
  const user = db.prepare("SELECT id FROM users WHERE email = ?").get(testEmail);
  const published = db.prepare("INSERT INTO posts (user_id,title,content,status) VALUES (?,?,?,'published')").run(user.id,"Discover searchable sunrise","A public creator post about photography.");
  db.prepare("INSERT INTO posts (user_id,title,content,status) VALUES (?,?,?,'draft')").run(user.id,"Private draft searchable sunrise","This draft must never appear.");
  const response = await fetch(`${baseUrl}/api/discover/feed?page=1&limit=1`, {headers:{Authorization:`Bearer ${accessToken}`}});
  const body = await response.json();
  assert.equal(response.status,200);assert.equal(body.success,true);assert.equal(body.posts.length,1);assert.ok(body.pagination.total>=1);
  assert.equal(body.posts.some(post=>post.title.includes("Private draft")),false);
  assert.equal("email" in body.posts[0],false);assert.equal("password_hash" in body.posts[0],false);
  const search = await fetch(`${baseUrl}/api/discover/search?q=sunrise&type=posts`,{headers:{Authorization:`Bearer ${accessToken}`}});
  const found = await search.json();assert.equal(search.status,200);
  assert.ok(found.posts.some(post=>post.id===Number(published.lastInsertRowid)));
  assert.equal(found.posts.some(post=>post.title.includes("Private draft")),false);assert.equal(found.creators.length,0);
  const invalid=await fetch(`${baseUrl}/api/discover/feed?page=0&limit=1000`,{headers:{Authorization:`Bearer ${accessToken}`}});assert.equal(invalid.status,422);
  const short=await fetch(`${baseUrl}/api/discover/search?q=x`,{headers:{Authorization:`Bearer ${accessToken}`}});assert.equal(short.status,422);
});

test("Step 11 creator search returns public profiles and treats SQL syntax as text", async () => {
  const response=await fetch(`${baseUrl}/api/auth/register`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:"Search Test Creator",email:`search-${crypto.randomUUID()}@example.test`,password:testPassword})});
  const registered=await response.json();assert.equal(response.status,201);
  const profile=await fetch(`${baseUrl}/api/creators/me`,{method:"PUT",headers:{Authorization:`Bearer ${registered.accessToken}`,"Content-Type":"application/json"},body:JSON.stringify({displayName:"Searchable Creator Studio",bio:"Travel and photography creator",avatarUrl:""})});
  assert.equal(profile.status,200);
  const search=await fetch(`${baseUrl}/api/discover/search?q=Searchable&type=creators`,{headers:{Authorization:`Bearer ${accessToken}`}});
  const body=await search.json();assert.equal(search.status,200);assert.ok(body.creators.some(c=>c.displayName==="Searchable Creator Studio"));assert.equal(body.posts.length,0);assert.equal("email" in body.creators[0],false);
  const injection=await fetch(`${baseUrl}/api/discover/search?q=${encodeURIComponent("' OR 1=1 --")}`,{headers:{Authorization:`Bearer ${accessToken}`}});
  assert.equal(injection.status,200);assert.equal((await injection.json()).posts.length,0);
});


test("Steps 12–16 community, messaging, notifications, brand deals and finance APIs enforce ownership", async () => {
  const headers = token => ({ Authorization: `Bearer ${token}`, "Content-Type": "application/json" });
  const register = async name => {
    const r = await fetch(`${baseUrl}/api/auth/register`, {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name,email:`${name.toLowerCase().replace(/[^a-z0-9]/g,"")}-${crypto.randomUUID()}@example.test`,password:testPassword})});
    assert.equal(r.status,201); return (await r.json()).accessToken;
  };
  const otherToken = await register("Community Recipient");
  const me = db.prepare("SELECT id FROM users WHERE email=?").get(testEmail);
  const otherResponse = await fetch(`${baseUrl}/api/auth/me`,{headers:headers(otherToken)});
  const otherId = (await otherResponse.json()).user.id;

  const followed = await fetch(`${baseUrl}/api/community/follow/${otherId}`,{method:"POST",headers:headers(accessToken)});
  assert.equal(followed.status,201);
  const following = await fetch(`${baseUrl}/api/community/follow/${otherId}`,{headers:headers(accessToken)});
  assert.equal(Boolean((await following.json()).following),true);

  const post = db.prepare("SELECT id FROM posts WHERE user_id=? AND status='published' ORDER BY id DESC LIMIT 1").get(me.id);
  const comment = await fetch(`${baseUrl}/api/community/posts/${post.id}/comments`,{method:"POST",headers:headers(otherToken),body:JSON.stringify({content:"Useful creator post."})});
  assert.equal(comment.status,201);
  const commentId = (await comment.json()).comment.id;
  const forbiddenDelete = await fetch(`${baseUrl}/api/community/comments/${commentId}`,{method:"DELETE",headers:headers(accessToken)});
  assert.equal(forbiddenDelete.status,404);

  const createdConversation = await fetch(`${baseUrl}/api/messages/conversations`,{method:"POST",headers:headers(accessToken),body:JSON.stringify({userId:otherId})});
  assert.equal(createdConversation.status,201);
  const conversationId = (await createdConversation.json()).conversationId;
  const sent = await fetch(`${baseUrl}/api/messages/conversations/${conversationId}`,{method:"POST",headers:headers(accessToken),body:JSON.stringify({body:"Hello from Creator Saathi."})});
  assert.equal(sent.status,201);
  const denied = await fetch(`${baseUrl}/api/messages/conversations/${conversationId}`,{headers:headers(accessToken.replace(/.$/,"x"))});
  assert.equal(denied.status,401);
  const history = await fetch(`${baseUrl}/api/messages/conversations/${conversationId}`,{headers:headers(otherToken)});
  assert.equal(history.status,200);
  assert.equal((await history.json()).messages[0].body,"Hello from Creator Saathi.");


  const outsiderToken = await register("Chat Outsider");
  const outsiderHistory = await fetch(`${baseUrl}/api/messages/conversations/${conversationId}`,{headers:headers(outsiderToken)});
  assert.equal(outsiderHistory.status,404);
  const typing = await fetch(`${baseUrl}/api/messages/conversations/${conversationId}/typing`,{method:"POST",headers:headers(accessToken)});
  assert.equal(typing.status,200);
  const typingState = await fetch(`${baseUrl}/api/messages/conversations/${conversationId}/typing`,{headers:headers(otherToken)});
  assert.equal((await typingState.json()).typing,true);
  const editDenied = await fetch(`${baseUrl}/api/messages/${(await (await fetch(`${baseUrl}/api/messages/conversations/${conversationId}`,{headers:headers(otherToken)})).json()).messages[0].id}`,{method:"PATCH",headers:headers(otherToken),body:JSON.stringify({body:"Hijack attempt"})});
  assert.equal(editDenied.status,403);
  const edited = await fetch(`${baseUrl}/api/messages/${(await (await fetch(`${baseUrl}/api/messages/conversations/${conversationId}`,{headers:headers(accessToken)})).json()).messages[0].id}`,{method:"PATCH",headers:headers(accessToken),body:JSON.stringify({body:"Edited secure message"})});
  assert.equal(edited.status,200);
  const editedId = (await edited.json()).message.id;
  const report = await fetch(`${baseUrl}/api/messages/${editedId}/report`,{method:"POST",headers:headers(otherToken),body:JSON.stringify({reason:"Test report"})});
  assert.equal(report.status,201);
  const duplicateReport = await fetch(`${baseUrl}/api/messages/${editedId}/report`,{method:"POST",headers:headers(otherToken),body:JSON.stringify({reason:"Duplicate report"})});
  assert.equal(duplicateReport.status,409);
  const searchMessages = await fetch(`${baseUrl}/api/messages/search?q=Edited`,{headers:headers(accessToken)});
  assert.equal(searchMessages.status,200);
  assert.ok((await searchMessages.json()).messages.some(m=>m.id===editedId));
  const outsiderSearch = await fetch(`${baseUrl}/api/messages/search?q=Edited`,{headers:headers(outsiderToken)});
  assert.equal((await outsiderSearch.json()).messages.length,0);
  const adminReportsDenied = await fetch(`${baseUrl}/api/admin/chat/reports`,{headers:headers(otherToken)});
  assert.equal(adminReportsDenied.status,403);
  const blocked = await fetch(`${baseUrl}/api/messages/users/${me.id}/block`,{method:"POST",headers:headers(otherToken)});
  assert.equal(blocked.status,201);
  const blockedSend = await fetch(`${baseUrl}/api/messages/conversations/${conversationId}`,{method:"POST",headers:headers(accessToken),body:JSON.stringify({body:"This must be blocked"})});
  assert.equal(blockedSend.status,403);
  const unblocked = await fetch(`${baseUrl}/api/messages/users/${me.id}/block`,{method:"DELETE",headers:headers(otherToken)});
  assert.equal(unblocked.status,200);
  const deleted = await fetch(`${baseUrl}/api/messages/${editedId}`,{method:"DELETE",headers:headers(accessToken)});
  assert.equal(deleted.status,200);
  const notices = await fetch(`${baseUrl}/api/notifications`,{headers:headers(otherToken)});
  const unreadCount = await fetch(`${baseUrl}/api/notifications/unread-count`,{headers:headers(otherToken)});
  assert.ok((await unreadCount.json()).unreadCount>=2);
  const preferenceUpdate = await fetch(`${baseUrl}/api/notifications/preferences`,{method:"PUT",headers:headers(accessToken),body:JSON.stringify({preferences:[{category:"follow",inAppEnabled:false}]})});
  assert.equal(preferenceUpdate.status,200);
  const followAgain = await fetch(`${baseUrl}/api/community/follow/${me.id}`,{method:"POST",headers:headers(otherToken)});
  assert.equal(followAgain.status,201);
  const prefRead = await fetch(`${baseUrl}/api/notifications/preferences`,{headers:headers(accessToken)});
  assert.equal((await prefRead.json()).preferences.find(x=>x.category==="follow").inAppEnabled,0);
  const noFollowNotice = await fetch(`${baseUrl}/api/notifications`,{headers:headers(accessToken)});
  assert.equal((await noFollowNotice.json()).notifications.some(n=>n.type==="follow"),false);
  const bulkRead = await fetch(`${baseUrl}/api/notifications/bulk`,{method:"POST",headers:headers(otherToken),body:JSON.stringify({action:"read",ids:[...(await (await fetch(`${baseUrl}/api/notifications`,{headers:headers(otherToken)})).json()).notifications.map(n=>n.id)]})});
  assert.equal(bulkRead.status,200);
  const archivedTarget = (await (await fetch(`${baseUrl}/api/notifications`,{headers:headers(otherToken)})).json()).notifications[0];
  const archiveOne = await fetch(`${baseUrl}/api/notifications/${archivedTarget.id}/archive`,{method:"PATCH",headers:headers(otherToken)});
  assert.equal(archiveOne.status,200);
  const archivedList = await fetch(`${baseUrl}/api/notifications?archived=true`,{headers:headers(otherToken)});
  assert.ok((await archivedList.json()).notifications.some(n=>n.id===archivedTarget.id));
  const foreignDelete = await fetch(`${baseUrl}/api/notifications/${archivedTarget.id}`,{method:"DELETE",headers:headers(accessToken)});
  assert.equal(foreignDelete.status,404);
  const invalidBulk = await fetch(`${baseUrl}/api/notifications/bulk`,{method:"POST",headers:headers(otherToken),body:JSON.stringify({action:"delete",ids:Array(101).fill(1)})});
  assert.equal(invalidBulk.status,422);
  const noticeBody = await notices.json();
  assert.equal(notices.status,200);
  assert.ok(noticeBody.notifications.some(n=>n.type==="follow"));
  assert.ok(noticeBody.notifications.some(n=>n.type==="message"));

  const campaign = await fetch(`${baseUrl}/api/brands/campaigns`,{method:"POST",headers:headers(accessToken),body:JSON.stringify({title:"Creator product launch",description:"A campaign for eligible creators to review a product.",budgetMinor:500000,currency:"INR"})});
  assert.equal(campaign.status,201);
  const campaignId = (await campaign.json()).campaignId;
  const opened = await fetch(`${baseUrl}/api/brands/campaigns/${campaignId}/status`,{method:"PATCH",headers:headers(accessToken),body:JSON.stringify({status:"open"})});
  assert.equal(opened.status,200);
  const application = await fetch(`${baseUrl}/api/brands/campaigns/${campaignId}/applications`,{method:"POST",headers:headers(otherToken),body:JSON.stringify({proposal:"I can create a product demonstration and publish a review."})});
  assert.equal(application.status,201);
  const applicationId = (await application.json()).applicationId;
  const decision = await fetch(`${baseUrl}/api/brands/applications/${applicationId}`,{method:"PATCH",headers:headers(accessToken),body:JSON.stringify({status:"accepted"})});
  assert.equal(decision.status,200);

  db.prepare("UPDATE users SET role='owner_admin' WHERE id=?").run(me.id);
  try {
    const credit = await fetch(`${baseUrl}/api/admin/finance/earnings`,{method:"POST",headers:headers(accessToken),body:JSON.stringify({creatorId:otherId,sourceType:"verified_campaign",sourceId:campaignId,amountMinor:1000,currency:"INR"})});
    assert.equal(credit.status,201);
    const earnings = await fetch(`${baseUrl}/api/creator/earnings`,{headers:headers(otherToken)});
    assert.equal((await earnings.json()).totals[0].availableMinor,1000);
    const withdrawal = await fetch(`${baseUrl}/api/creator/withdrawals`,{method:"POST",headers:headers(otherToken),body:JSON.stringify({amountMinor:500,currency:"INR"})});
    assert.equal(withdrawal.status,201);
    const overdraw = await fetch(`${baseUrl}/api/creator/withdrawals`,{method:"POST",headers:headers(otherToken),body:JSON.stringify({amountMinor:600,currency:"INR"})});
    assert.equal(overdraw.status,409);
    const requestAudit = db.prepare("SELECT COUNT(*) AS total FROM admin_audit_logs WHERE action='finance.withdrawal.requested'").get().total;
    assert.ok(requestAudit >= 1);
    const withdrawalId = (await withdrawal.json()).withdrawalId;
    const approved = await fetch(`${baseUrl}/api/admin/finance/withdrawals/${withdrawalId}`,{method:"PATCH",headers:headers(accessToken),body:JSON.stringify({status:"approved",adminNote:"Verified payout request"})});
    assert.equal(approved.status,200);
    const withdrawalAudit = db.prepare("SELECT COUNT(*) AS total FROM admin_audit_logs WHERE action='finance.withdrawal.approved'").get().total;
    assert.ok(withdrawalAudit >= 1);
    const approvedRows = await fetch(`${baseUrl}/api/creator/withdrawals`,{headers:headers(otherToken)});
    assert.equal((await approvedRows.json()).withdrawals[0].status,"approved");
    const duplicateCredit = await fetch(`${baseUrl}/api/admin/finance/earnings`,{method:"POST",headers:headers(accessToken),body:JSON.stringify({creatorId:otherId,sourceType:"verified_campaign",sourceId:campaignId,amountMinor:1000,currency:"INR"})});
    assert.equal(duplicateCredit.status,409);
  } finally {
    db.prepare("UPDATE users SET role='user' WHERE id=?").run(me.id);
  }
});


test("Step 15 brand marketplace enforces discovery, ownership and application lifecycle", async () => {
  const headers = token => ({Authorization:`Bearer ${token}`,"Content-Type":"application/json"});
  const register = async name => {
    const response=await fetch(`${baseUrl}/api/auth/register`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name,email:`${name.toLowerCase().replace(/[^a-z0-9]/g,"")}-${crypto.randomUUID()}@example.test`,password:testPassword})});
    assert.equal(response.status,201);return (await response.json()).accessToken;
  };
  const brandToken=await register("Step Fifteen Brand");
  const creatorToken=await register("Step Fifteen Creator");
  const outsiderToken=await register("Step Fifteen Outsider");
  const create=await fetch(`${baseUrl}/api/brands/campaigns`,{method:"POST",headers:headers(brandToken),body:JSON.stringify({title:"Verified creator launch",description:"Create a product demonstration for our new launch.",budgetMinor:250000,currency:"INR"})});
  assert.equal(create.status,201);
  const campaignId=(await create.json()).campaignId;
  const hidden=await fetch(`${baseUrl}/api/brands/campaigns/${campaignId}`,{headers:headers(outsiderToken)});
  assert.equal(hidden.status,404);
  const opened=await fetch(`${baseUrl}/api/brands/campaigns/${campaignId}/status`,{method:"PATCH",headers:headers(brandToken),body:JSON.stringify({status:"open"})});
  assert.equal(opened.status,200);
  const found=await fetch(`${baseUrl}/api/brands/campaigns?q=Verified&currency=INR`,{headers:headers(creatorToken)});
  const foundBody=await found.json();assert.equal(found.status,200);assert.ok(foundBody.campaigns.some(x=>x.id===campaignId));
  const apply=await fetch(`${baseUrl}/api/brands/campaigns/${campaignId}/applications`,{method:"POST",headers:headers(creatorToken),body:JSON.stringify({proposal:"I can deliver a creator-led product demo and report measurable engagement."})});
  assert.equal(apply.status,201);
  const applicationId=(await apply.json()).applicationId;
  const duplicate=await fetch(`${baseUrl}/api/brands/campaigns/${campaignId}/applications`,{method:"POST",headers:headers(creatorToken),body:JSON.stringify({proposal:"A second proposal for the same campaign."})});
  assert.equal(duplicate.status,409);
  const received=await fetch(`${baseUrl}/api/brands/applications?status=pending`,{headers:headers(brandToken)});
  assert.ok((await received.json()).applications.some(x=>x.id===applicationId));
  const forbidden=await fetch(`${baseUrl}/api/brands/applications/${applicationId}`,{method:"PATCH",headers:headers(outsiderToken),body:JSON.stringify({status:"accepted"})});
  assert.equal(forbidden.status,403);
  const withdraw=await fetch(`${baseUrl}/api/brands/applications/${applicationId}`,{method:"PATCH",headers:headers(creatorToken),body:JSON.stringify({status:"withdrawn"})});
  assert.equal(withdraw.status,200);
  const staleDecision=await fetch(`${baseUrl}/api/brands/applications/${applicationId}`,{method:"PATCH",headers:headers(brandToken),body:JSON.stringify({status:"accepted"})});
  assert.equal(staleDecision.status,409);
  const close=await fetch(`${baseUrl}/api/brands/campaigns/${campaignId}/status`,{method:"PATCH",headers:headers(brandToken),body:JSON.stringify({status:"closed"})});
  assert.equal(close.status,200);
  const reopen=await fetch(`${baseUrl}/api/brands/campaigns/${campaignId}/status`,{method:"PATCH",headers:headers(brandToken),body:JSON.stringify({status:"open"})});
  assert.equal(reopen.status,409);
  const ownDraft=await fetch(`${baseUrl}/api/brands/campaigns`,{method:"POST",headers:headers(brandToken),body:JSON.stringify({title:"Draft campaign",description:"A draft that can be deleted before publishing.",budgetMinor:0,currency:"INR"})});
  const draftId=(await ownDraft.json()).campaignId;
  const deleted=await fetch(`${baseUrl}/api/brands/campaigns/${draftId}`,{method:"DELETE",headers:headers(brandToken)});
  assert.equal(deleted.status,200);
  const audit=db.prepare("SELECT COUNT(*) AS total FROM admin_audit_logs WHERE action LIKE 'brand.%'").get().total;
  assert.ok(audit>=4);
});


test("Step 15 security: private applicant contact data is never disclosed and campaign transitions are constrained", async () => {
  const headers = token => ({Authorization:`Bearer ${token}`,"Content-Type":"application/json"});
  const register = async name => {
    const response=await fetch(`${baseUrl}/api/auth/register`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name,email:`${name.toLowerCase().replace(/[^a-z0-9]/g,"")}-${crypto.randomUUID()}@example.test`,password:testPassword})});
    assert.equal(response.status,201);return (await response.json()).accessToken;
  };
  const brandToken=await register("Privacy Brand");
  const creatorToken=await register("Privacy Creator");
  const outsiderToken=await register("Privacy Outsider");
  const draft=await fetch(`${baseUrl}/api/brands/campaigns`,{method:"POST",headers:headers(brandToken),body:JSON.stringify({title:"Privacy test campaign",description:"A campaign used to verify applicant privacy and state transitions.",budgetMinor:10000,currency:"INR"})});
  assert.equal(draft.status,201);const id=(await draft.json()).campaignId;
  const invalidTransition=await fetch(`${baseUrl}/api/brands/campaigns/${id}/status`,{method:"PATCH",headers:headers(brandToken),body:JSON.stringify({status:"paused"})});
  assert.equal(invalidTransition.status,409);
  const invalidRange=await fetch(`${baseUrl}/api/brands/campaigns?minBudget=20000&maxBudget=10000`,{headers:headers(brandToken)});
  assert.equal(invalidRange.status,422);
  const publish=await fetch(`${baseUrl}/api/brands/campaigns/${id}/status`,{method:"PATCH",headers:headers(brandToken),body:JSON.stringify({status:"open"})});
  assert.equal(publish.status,200);
  const apply=await fetch(`${baseUrl}/api/brands/campaigns/${id}/applications`,{method:"POST",headers:headers(creatorToken),body:JSON.stringify({proposal:"I will produce the deliverables and share the campaign performance report."})});
  assert.equal(apply.status,201);
  const ownerInbox=await fetch(`${baseUrl}/api/brands/applications`,{headers:headers(brandToken)});
  const inboxBody=await ownerInbox.json();assert.equal(ownerInbox.status,200);
  assert.ok(inboxBody.applications.length>0);
  assert.equal("creatorEmail" in inboxBody.applications[0],false);
  assert.equal("email" in inboxBody.applications[0],false);
  const outsiderInbox=await fetch(`${baseUrl}/api/brands/applications`,{headers:headers(outsiderToken)});
  assert.equal((await outsiderInbox.json()).applications.length,0);
  const unauthenticated=await fetch(`${baseUrl}/api/brands/campaigns`);
  assert.equal(unauthenticated.status,401);
});


test("authentication rate limiter blocks requests beyond the configured threshold", () => {
  const limiter = createRateLimiter({ scope: "ci-rate-limit", limit: 2, windowSeconds: 60 });
  const req = { socket: { remoteAddress: "127.0.0.77" } };
  let passed = 0;
  let status = 200;
  let payload;
  let retryAfter;
  const res = {
    set(name, value) { if (name === "Retry-After") retryAfter = value; return this; },
    status(value) { status = value; return this; },
    json(value) { payload = value; return this; }
  };
  limiter(req, res, () => { passed += 1; });
  limiter(req, res, () => { passed += 1; });
  limiter(req, res, () => { passed += 1; });
  assert.equal(passed, 2);
  assert.equal(status, 429);
  assert.equal(payload.success, false);
  assert.equal(Number(retryAfter) > 0, true);
  const key = "ci-rate-limit:" + crypto.createHash("sha256").update("127.0.0.77").digest("hex");
  db.prepare("DELETE FROM auth_rate_limits WHERE bucket_key=?").run(key);
});


test("logout revokes the current bearer token immediately and persists the revocation", async () => {
  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: testEmail, password: testPassword })
  });
  assert.equal(login.status, 200);
  const { accessToken: token } = await login.json();
  const headers = { Authorization: `Bearer ${token}` };

  const before = await fetch(`${baseUrl}/api/auth/me`, { headers });
  assert.equal(before.status, 200);

  const logout = await fetch(`${baseUrl}/api/auth/logout`, { method: "POST", headers });
  assert.equal(logout.status, 200);
  assert.equal((await logout.json()).success, true);

  const after = await fetch(`${baseUrl}/api/auth/me`, { headers });
  assert.equal(after.status, 401);
  assert.match((await after.json()).message, /revoked/i);
  const hash = crypto.createHash("sha256").update(token).digest("hex");
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM revoked_access_tokens WHERE token_hash=?").get(hash).count, 1);
});
