"use strict";
const express = require("express");
const { db } = require("../config/database");
const { requireAuth, requireRole } = require("../middleware/auth");
const router = express.Router();
router.use(["/community","/messages","/notifications","/brands","/creator","/admin/finance","/admin/chat"],requireAuth);
const pageArgs = q => { const page=Number(q.page||1), limit=Number(q.limit||20); return Number.isSafeInteger(page)&&page>0&&page<=10000&&Number.isSafeInteger(limit)&&limit>0&&limit<=50?{page,limit,offset:(page-1)*limit}:null; };
const notificationCategories = ["follow","comment","message","brand_application","system"];
const notify = (userId, actorId, type, entityType, entityId, message) => {
 const category=notificationCategories.includes(type)?type:"system";
 const preference=db.prepare("SELECT in_app_enabled FROM notification_preferences WHERE user_id=? AND category=?").get(userId,category);
 if(preference&&preference.in_app_enabled===0)return {changes:0};
 return db.prepare("INSERT INTO notifications(user_id,actor_id,type,entity_type,entity_id,message) VALUES(?,?,?,?,?,?)").run(userId,actorId,type,entityType,entityId,message);
};
const isMember = (conversationId,userId) => !!db.prepare("SELECT 1 FROM conversation_members WHERE conversation_id=? AND user_id=?").get(conversationId,userId);

// STEP 12 — Follow graph and published-post comments.
router.post("/community/follow/:userId",(req,res,next)=>{try{const target=Number(req.params.userId);if(!Number.isSafeInteger(target)||target<1||target===req.user.id)return res.status(422).json({success:false,message:"Invalid creator"});const exists=db.prepare("SELECT id FROM users WHERE id=? AND status='active'").get(target);if(!exists)return res.status(404).json({success:false,message:"Account not found"});const followed=db.prepare("INSERT OR IGNORE INTO follows(follower_id,following_id) VALUES(?,?)").run(req.user.id,target);if(followed.changes)notify(target,req.user.id,"follow","user",req.user.id,"Someone followed you.");return res.status(201).json({success:true,following:true,created:Boolean(followed.changes)});}catch(e){next(e);}});
router.delete("/community/follow/:userId",(req,res,next)=>{try{const target=Number(req.params.userId);db.prepare("DELETE FROM follows WHERE follower_id=? AND following_id=?").run(req.user.id,target);res.json({success:true,following:false});}catch(e){next(e);}});
router.get("/community/follow/:userId",(req,res,next)=>{try{const target=Number(req.params.userId);const row=db.prepare("SELECT EXISTS(SELECT 1 FROM follows WHERE follower_id=? AND following_id=?) AS following,(SELECT COUNT(*) FROM follows WHERE following_id=?) AS followers,(SELECT COUNT(*) FROM follows WHERE follower_id=?) AS followingCount").get(req.user.id,target,target,target);res.json({success:true,...row});}catch(e){next(e);}});
router.post("/community/posts/:postId/comments",(req,res,next)=>{try{const postId=Number(req.params.postId),body=typeof req.body?.content==="string"?req.body.content.trim():"";if(!Number.isSafeInteger(postId)||postId<1||body.length<1||body.length>2000)return res.status(422).json({success:false,message:"Comment must be 1–2000 characters"});const post=db.prepare("SELECT user_id FROM posts WHERE id=? AND status='published'").get(postId);if(!post)return res.status(404).json({success:false,message:"Published post not found"});const r=db.prepare("INSERT INTO comments(post_id,user_id,content) VALUES(?,?,?)").run(postId,req.user.id,body);if(post.user_id!==req.user.id)notify(post.user_id,req.user.id,"comment","post",postId,"Someone commented on your post.");res.status(201).json({success:true,comment:{id:Number(r.lastInsertRowid),postId,userId:req.user.id,content:body}});}catch(e){next(e);}});
router.get("/community/posts/:postId/comments",(req,res,next)=>{try{const postId=Number(req.params.postId),p=pageArgs(req.query);if(!p)return res.status(422).json({success:false,message:"Invalid pagination"});const post=db.prepare("SELECT id FROM posts WHERE id=? AND status='published'").get(postId);if(!post)return res.status(404).json({success:false,message:"Published post not found"});const total=db.prepare("SELECT COUNT(*) total FROM comments WHERE post_id=?").get(postId).total;const comments=db.prepare("SELECT c.id,c.user_id AS userId,COALESCE(cp.display_name,u.name) AS displayName,c.content,c.created_at AS createdAt FROM comments c JOIN users u ON u.id=c.user_id LEFT JOIN creator_profiles cp ON cp.user_id=u.id WHERE c.post_id=? ORDER BY c.id DESC LIMIT ? OFFSET ?").all(postId,p.limit,p.offset);res.json({success:true,comments,pagination:{page:p.page,limit:p.limit,total,pages:Math.ceil(total/p.limit)}});}catch(e){next(e);}});
router.delete("/community/comments/:commentId",(req,res,next)=>{try{const id=Number(req.params.commentId);const r=db.prepare("DELETE FROM comments WHERE id=? AND user_id=?").run(id,req.user.id);if(!r.changes)return res.status(404).json({success:false,message:"Your comment was not found"});res.json({success:true});}catch(e){next(e);}});

// STEP 13 — Secure private messaging, polling updates and abuse controls.
const chatWindows = new Map();
const typingUsers = new Map();
function consumeChatLimit(key, limit, windowMs) {
  const now=Date.now(), entry=chatWindows.get(key);
  if(!entry||now-entry.start>=windowMs){chatWindows.set(key,{start:now,count:1});return true;}
  if(entry.count>=limit)return false;
  entry.count++;return true;
}
function blockedBetween(a,b) {
  return !!db.prepare("SELECT 1 FROM conversation_blocks WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?)").get(a,b,b,a);
}
function chatMember(req,res,id) {
  if(!Number.isSafeInteger(id)||id<1||!isMember(id,req.user.id)){res.status(404).json({success:false,message:"Conversation not found"});return false;}
  return true;
}
router.post("/messages/conversations",(req,res,next)=>{try{
 const other=Number(req.body?.userId);
 if(!Number.isSafeInteger(other)||other<1||other===req.user.id)return res.status(422).json({success:false,message:"A valid recipient is required"});
 if(!consumeChatLimit("conversation:"+req.user.id,10,60000))return res.status(429).json({success:false,message:"Too many new conversations. Try again shortly."});
 if(!db.prepare("SELECT id FROM users WHERE id=? AND status='active'").get(other))return res.status(404).json({success:false,message:"Recipient not found"});
 if(blockedBetween(req.user.id,other))return res.status(403).json({success:false,message:"Messaging is unavailable for this user pair"});
 const low=Math.min(req.user.id,other),high=Math.max(req.user.id,other);
 db.exec("BEGIN IMMEDIATE");
 try {
   let existing=db.prepare("SELECT conversation_id AS id FROM direct_conversation_pairs WHERE user_low_id=? AND user_high_id=?").get(low,high);
   if(!existing){existing=db.prepare("SELECT c.id FROM conversations c JOIN conversation_members a ON a.conversation_id=c.id AND a.user_id=? JOIN conversation_members b ON b.conversation_id=c.id AND b.user_id=? WHERE (SELECT COUNT(*) FROM conversation_members m WHERE m.conversation_id=c.id)=2 ORDER BY c.id LIMIT 1").get(low,high);if(existing)db.prepare("INSERT OR IGNORE INTO direct_conversation_pairs(user_low_id,user_high_id,conversation_id) VALUES(?,?,?)").run(low,high,existing.id);}
   if(existing){db.exec("COMMIT");return res.json({success:true,conversationId:existing.id,existing:true});}
   const c=db.prepare("INSERT INTO conversations DEFAULT VALUES").run(),id=Number(c.lastInsertRowid);
   db.prepare("INSERT INTO conversation_members(conversation_id,user_id) VALUES(?,?),(?,?)").run(id,req.user.id,id,other);
   db.prepare("INSERT INTO direct_conversation_pairs(user_low_id,user_high_id,conversation_id) VALUES(?,?,?)").run(low,high,id);
   db.exec("COMMIT");return res.status(201).json({success:true,conversationId:id,existing:false});
 } catch(error){try{db.exec("ROLLBACK");}catch{} throw error;}
 }catch(e){next(e);}});
router.get("/messages/conversations",(req,res,next)=>{try{
 const conversations=db.prepare("SELECT c.id,(SELECT user_id FROM conversation_members x WHERE x.conversation_id=c.id AND x.user_id<>cm.user_id LIMIT 1) AS otherUserId,c.updated_at AS updatedAt,(SELECT body FROM messages m WHERE m.conversation_id=c.id ORDER BY m.id DESC LIMIT 1) AS lastMessage,(SELECT COUNT(*) FROM messages m WHERE m.conversation_id=c.id AND m.sender_id<>? AND m.read_at IS NULL) AS unreadCount FROM conversations c JOIN conversation_members cm ON cm.conversation_id=c.id WHERE cm.user_id=? AND NOT EXISTS (SELECT 1 FROM conversation_members other JOIN conversation_blocks b ON ((b.blocker_id=other.user_id AND b.blocked_id=cm.user_id) OR (b.blocker_id=cm.user_id AND b.blocked_id=other.user_id)) WHERE other.conversation_id=c.id AND other.user_id<>cm.user_id) ORDER BY c.updated_at DESC LIMIT 100").all(req.user.id,req.user.id);
 res.json({success:true,conversations});
 }catch(e){next(e);}});
router.get("/messages/conversations/:id",(req,res,next)=>{try{
 const id=Number(req.params.id),p=pageArgs(req.query);if(!p)return res.status(422).json({success:false,message:"Invalid pagination"});
 if(!chatMember(req,res,id))return;
 const after=req.query.after===undefined?null:Number(req.query.after);
 if(after!==null&&(!Number.isSafeInteger(after)||after<0))return res.status(422).json({success:false,message:"Invalid message cursor"});
 const messages=after===null
 ?db.prepare("SELECT id,sender_id AS senderId,body,read_at AS readAt,created_at AS createdAt FROM messages WHERE conversation_id=? ORDER BY id DESC LIMIT ? OFFSET ?").all(id,p.limit,p.offset).reverse()
 :db.prepare("SELECT id,sender_id AS senderId,body,read_at AS readAt,created_at AS createdAt FROM messages WHERE conversation_id=? AND id>? ORDER BY id ASC LIMIT 100").all(id,after);
 db.prepare("UPDATE messages SET read_at=COALESCE(read_at,CURRENT_TIMESTAMP) WHERE conversation_id=? AND sender_id<>? AND read_at IS NULL").run(id,req.user.id);
 res.json({success:true,messages,pagination:{page:p.page,limit:p.limit},nextCursor:messages.length?messages[messages.length-1].id:after||0});
 }catch(e){next(e);}});
router.post("/messages/conversations/:id",(req,res,next)=>{try{
 const id=Number(req.params.id),body=typeof req.body?.body==="string"?req.body.body.trim():"";
 if(!chatMember(req,res,id))return;
 if(!body||body.length>5000)return res.status(422).json({success:false,message:"Message must be 1–5000 characters"});
 if(!consumeChatLimit("message:"+req.user.id,30,60000))return res.status(429).json({success:false,message:"Message rate limit reached. Try again shortly."});
 const other=db.prepare("SELECT user_id FROM conversation_members WHERE conversation_id=? AND user_id<>?").get(id,req.user.id);
 if(!other||blockedBetween(req.user.id,other.user_id))return res.status(403).json({success:false,message:"Messaging is blocked for this conversation"});
 const result=db.prepare("INSERT INTO messages(conversation_id,sender_id,body) VALUES(?,?,?)").run(id,req.user.id,body);
 db.prepare("UPDATE conversations SET updated_at=CURRENT_TIMESTAMP WHERE id=?").run(id);
 notify(other.user_id,req.user.id,"message","conversation",id,"You received a new message.");
 res.status(201).json({success:true,message:{id:Number(result.lastInsertRowid),conversationId:id,senderId:req.user.id,body}});
 }catch(e){next(e);}});
router.patch("/messages/:id",(req,res,next)=>{try{
 const id=Number(req.params.id),body=typeof req.body?.body==="string"?req.body.body.trim():"";
 if(!Number.isSafeInteger(id)||id<1||!body||body.length>5000)return res.status(422).json({success:false,message:"Message body must be 1–5000 characters"});
 const m=db.prepare("SELECT id,conversation_id,sender_id,created_at FROM messages WHERE id=?").get(id);
 if(!m||!isMember(m.conversation_id,req.user.id))return res.status(404).json({success:false,message:"Message not found"});
 if(m.sender_id!==req.user.id)return res.status(403).json({success:false,message:"You can edit only your own messages"});
 if(Date.now()-Date.parse(m.created_at.replace(" ","T")+"Z")>15*60*1000)return res.status(409).json({success:false,message:"Edit window has expired"});
 db.prepare("UPDATE messages SET body=? WHERE id=? AND sender_id=?").run(body,id,req.user.id);
 res.json({success:true,message:{id,body,edited:true}});
 }catch(e){next(e);}});
router.delete("/messages/:id",(req,res,next)=>{try{
 const id=Number(req.params.id),m=db.prepare("SELECT id,conversation_id,sender_id,created_at FROM messages WHERE id=?").get(id);
 if(!m||!isMember(m.conversation_id,req.user.id))return res.status(404).json({success:false,message:"Message not found"});
 if(m.sender_id!==req.user.id)return res.status(403).json({success:false,message:"You can delete only your own messages"});
 if(Date.now()-Date.parse(m.created_at.replace(" ","T")+"Z")>15*60*1000)return res.status(409).json({success:false,message:"Delete window has expired"});
 db.prepare("UPDATE messages SET body='[Message deleted]' WHERE id=? AND sender_id=?").run(id,req.user.id);
 res.json({success:true,deleted:true});
 }catch(e){next(e);}});
router.post("/messages/users/:userId/block",(req,res,next)=>{try{
 const target=Number(req.params.userId);if(!Number.isSafeInteger(target)||target<1||target===req.user.id)return res.status(422).json({success:false,message:"Invalid user"});
 if(!db.prepare("SELECT id FROM users WHERE id=? AND status='active'").get(target))return res.status(404).json({success:false,message:"User not found"});
 db.prepare("INSERT OR IGNORE INTO conversation_blocks(blocker_id,blocked_id) VALUES(?,?)").run(req.user.id,target);
 res.status(201).json({success:true,blocked:true});
 }catch(e){next(e);}});
router.delete("/messages/users/:userId/block",(req,res,next)=>{try{db.prepare("DELETE FROM conversation_blocks WHERE blocker_id=? AND blocked_id=?").run(req.user.id,Number(req.params.userId));res.json({success:true,blocked:false});}catch(e){next(e);}});
router.post("/messages/:id/report",(req,res,next)=>{try{
 const id=Number(req.params.id),reason=typeof req.body?.reason==="string"?req.body.reason.trim().slice(0,500):"";
 const m=db.prepare("SELECT id,conversation_id FROM messages WHERE id=?").get(id);
 if(!m||!isMember(m.conversation_id,req.user.id))return res.status(404).json({success:false,message:"Message not found"});
 if(!reason)return res.status(422).json({success:false,message:"A report reason is required"});
 const r=db.prepare("INSERT OR IGNORE INTO message_reports(message_id,reporter_id,reason) VALUES(?,?,?)").run(id,req.user.id,reason);
 if(!r.changes)return res.status(409).json({success:false,message:"You already reported this message"});
 res.status(201).json({success:true,reported:true});
 }catch(e){next(e);}});
router.get("/messages/search",(req,res,next)=>{try{
 const q=typeof req.query.q==="string"?req.query.q.trim():"";if(q.length<2||q.length>100)return res.status(422).json({success:false,message:"Search query must be 2–100 characters"});
 const term="%"+q+"%";
 const rows=db.prepare("SELECT m.id,m.conversation_id AS conversationId,m.sender_id AS senderId,m.body,m.created_at AS createdAt FROM messages m JOIN conversation_members cm ON cm.conversation_id=m.conversation_id AND cm.user_id=? WHERE m.body LIKE ? ESCAPE '\\' AND NOT EXISTS (SELECT 1 FROM conversation_members x JOIN conversation_blocks b ON ((b.blocker_id=x.user_id AND b.blocked_id=cm.user_id) OR (b.blocker_id=cm.user_id AND b.blocked_id=x.user_id)) WHERE x.conversation_id=m.conversation_id AND x.user_id<>cm.user_id) ORDER BY m.id DESC LIMIT 50").all(req.user.id,term);
 res.json({success:true,messages:rows});
 }catch(e){next(e);}});
router.get("/admin/chat/reports",requireRole("owner_admin","admin"),(req,res,next)=>{try{
 const rows=db.prepare("SELECT r.id,r.message_id AS messageId,r.reporter_id AS reporterId,r.reason,r.status,r.created_at AS createdAt,m.sender_id AS senderId,m.body,m.conversation_id AS conversationId FROM message_reports r JOIN messages m ON m.id=r.message_id ORDER BY r.id DESC LIMIT 200").all();
 res.json({success:true,reports:rows});
 }catch(e){next(e);}});
router.patch("/admin/chat/reports/:id",requireRole("owner_admin","admin"),(req,res,next)=>{try{
 const status=req.body?.status;if(!["reviewed","dismissed","actioned"].includes(status))return res.status(422).json({success:false,message:"Invalid report status"});
 const r=db.prepare("UPDATE message_reports SET status=? WHERE id=? AND status='open'").run(status,Number(req.params.id));
 if(!r.changes)return res.status(404).json({success:false,message:"Open report not found"});
 db.prepare("INSERT INTO admin_audit_logs(admin_user_id,action,details) VALUES(?,?,?)").run(req.user.id,"chat.report.review",JSON.stringify({reportId:Number(req.params.id),status}));
 res.json({success:true,status});
 }catch(e){next(e);}});
router.post("/messages/conversations/:id/typing",(req,res,next)=>{try{
 const id=Number(req.params.id);if(!chatMember(req,res,id))return;
 const other=db.prepare("SELECT user_id FROM conversation_members WHERE conversation_id=? AND user_id<>?").get(id,req.user.id);
 if(!other||blockedBetween(req.user.id,other.user_id))return res.status(403).json({success:false,message:"Typing status unavailable"});
 const key=id+":"+req.user.id;typingUsers.set(key,Date.now());res.json({success:true});
 }catch(e){next(e);}});
router.get("/messages/conversations/:id/typing",(req,res,next)=>{try{
 const id=Number(req.params.id);if(!chatMember(req,res,id))return;
 const other=db.prepare("SELECT user_id FROM conversation_members WHERE conversation_id=? AND user_id<>?").get(id,req.user.id);
 if(!other||blockedBetween(req.user.id,other.user_id))return res.json({success:true,typing:false});
 const at=typingUsers.get(id+":"+other.user_id)||0;res.json({success:true,typing:Date.now()-at<5000});
 }catch(e){next(e);}});
// STEP 14 — Notification center, preferences, inbox controls and privacy.
router.get("/notifications/unread-count",(req,res,next)=>{try{
 const unread=db.prepare("SELECT COUNT(*) AS total FROM notifications WHERE user_id=? AND read_at IS NULL AND archived_at IS NULL").get(req.user.id).total;
 res.json({success:true,unreadCount:unread});
 }catch(e){next(e);}});
router.get("/notifications/preferences",(req,res,next)=>{try{
 db.prepare("INSERT OR IGNORE INTO notification_preferences(user_id,category) VALUES(?,?),(?,?),(?,?),(?,?),(?,?)").run(req.user.id,"follow",req.user.id,"comment",req.user.id,"message",req.user.id,"brand_application",req.user.id,"system");
 const categories=db.prepare("SELECT category,in_app_enabled AS inAppEnabled,email_enabled AS emailEnabled,push_enabled AS pushEnabled FROM notification_preferences WHERE user_id=? ORDER BY category").all(req.user.id);
 res.json({success:true,preferences:categories});
 }catch(e){next(e);}});
router.put("/notifications/preferences",(req,res,next)=>{try{
 const values=req.body?.preferences;
 if(!Array.isArray(values)||values.length>5)return res.status(422).json({success:false,message:"Preferences must be an array of up to five categories"});
 const allowed=new Set(notificationCategories);
 for(const item of values){if(!item||!allowed.has(item.category)||![true,false,0,1].includes(item.inAppEnabled))return res.status(422).json({success:false,message:"Invalid notification preference"});}
 const upsert=db.prepare("INSERT INTO notification_preferences(user_id,category,in_app_enabled,email_enabled,push_enabled) VALUES(?,?,?,?,?) ON CONFLICT(user_id,category) DO UPDATE SET in_app_enabled=excluded.in_app_enabled,email_enabled=excluded.email_enabled,push_enabled=excluded.push_enabled");
 for(const item of values)upsert.run(req.user.id,item.category,item.inAppEnabled?1:0,0,0);
 const preferences=db.prepare("SELECT category,in_app_enabled AS inAppEnabled,email_enabled AS emailEnabled,push_enabled AS pushEnabled FROM notification_preferences WHERE user_id=? ORDER BY category").all(req.user.id);
 res.json({success:true,preferences});
 }catch(e){next(e);}});
router.get("/notifications",(req,res,next)=>{try{
 const p=pageArgs(req.query);if(!p)return res.status(422).json({success:false,message:"Invalid pagination"});
 const unreadOnly=req.query.unread==="true",archived=req.query.archived==="true",type=typeof req.query.type==="string"?req.query.type:"";
 if(type&&!notificationCategories.includes(type))return res.status(422).json({success:false,message:"Invalid notification type"});
 const where=["user_id=?","archived_at IS "+(archived?"NOT NULL":"NULL")],args=[req.user.id];
 if(unreadOnly){where.push("read_at IS NULL");}
 if(type){where.push("type=?");args.push(type);}
 const rows=db.prepare("SELECT id,actor_id AS actorId,type,entity_type AS entityType,entity_id AS entityId,message,read_at AS readAt,archived_at AS archivedAt,created_at AS createdAt FROM notifications WHERE "+where.join(" AND ")+" ORDER BY id DESC LIMIT ? OFFSET ?").all(...args,p.limit,p.offset);
 const unread=db.prepare("SELECT COUNT(*) AS total FROM notifications WHERE user_id=? AND read_at IS NULL AND archived_at IS NULL").get(req.user.id).total;
 const total=db.prepare("SELECT COUNT(*) AS total FROM notifications WHERE "+where.join(" AND ")).get(...args).total;
 res.json({success:true,notifications:rows,unreadCount:unread,pagination:{page:p.page,limit:p.limit,total,pages:Math.ceil(total/p.limit)}});
 }catch(e){next(e);}});
router.patch("/notifications/:id/read",(req,res,next)=>{try{
 const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)return res.status(422).json({success:false,message:"Invalid notification"});
 const r=db.prepare("UPDATE notifications SET read_at=COALESCE(read_at,CURRENT_TIMESTAMP) WHERE id=? AND user_id=? AND archived_at IS NULL").run(id,req.user.id);
 if(!r.changes)return res.status(404).json({success:false,message:"Notification not found"});
 res.json({success:true});
 }catch(e){next(e);}});
router.post("/notifications/read-all",(req,res,next)=>{try{
 const r=db.prepare("UPDATE notifications SET read_at=CURRENT_TIMESTAMP WHERE user_id=? AND read_at IS NULL AND archived_at IS NULL").run(req.user.id);
 res.json({success:true,updated:r.changes});
 }catch(e){next(e);}});
router.patch("/notifications/:id/archive",(req,res,next)=>{try{
 const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)return res.status(422).json({success:false,message:"Invalid notification"});
 const r=db.prepare("UPDATE notifications SET archived_at=COALESCE(archived_at,CURRENT_TIMESTAMP) WHERE id=? AND user_id=?").run(id,req.user.id);
 if(!r.changes)return res.status(404).json({success:false,message:"Notification not found"});
 res.json({success:true,archived:true});
 }catch(e){next(e);}});
router.delete("/notifications/read",(req,res,next)=>{try{
 const r=db.prepare("DELETE FROM notifications WHERE user_id=? AND read_at IS NOT NULL").run(req.user.id);
 res.json({success:true,deleted:r.changes});
 }catch(e){next(e);}});
router.delete("/notifications/:id",(req,res,next)=>{try{
 const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)return res.status(422).json({success:false,message:"Invalid notification"});
 const r=db.prepare("DELETE FROM notifications WHERE id=? AND user_id=?").run(id,req.user.id);
 if(!r.changes)return res.status(404).json({success:false,message:"Notification not found"});
 res.json({success:true,deleted:true});
 }catch(e){next(e);}});
router.post("/notifications/bulk",(req,res,next)=>{try{
 const ids=req.body?.ids,action=req.body?.action;
 if(!Array.isArray(ids)||ids.length<1||ids.length>100||ids.some(id=>!Number.isSafeInteger(id)||id<1)||new Set(ids).size!==ids.length||!["read","archive","delete"].includes(action))return res.status(422).json({success:false,message:"Provide 1–100 unique notification IDs and a valid action"});
 const stmt=action==="read"?db.prepare("UPDATE notifications SET read_at=COALESCE(read_at,CURRENT_TIMESTAMP) WHERE user_id=? AND id=?"):action==="archive"?db.prepare("UPDATE notifications SET archived_at=COALESCE(archived_at,CURRENT_TIMESTAMP) WHERE user_id=? AND id=?"):db.prepare("DELETE FROM notifications WHERE user_id=? AND id=?");
 let updated=0;for(const id of ids)updated+=stmt.run(req.user.id,id).changes;
 res.json({success:true,updated,action});
 }catch(e){next(e);}});

// STEP 15 — Brand campaign marketplace and creator applications.
function campaignIdFrom(req,res) {
 const id=Number(req.params.id);
 if(!Number.isSafeInteger(id)||id<1){res.status(422).json({success:false,message:"Invalid campaign ID"});return null;}
 return id;
}
router.post("/brands/campaigns",(req,res,next)=>{try{
 const title=typeof req.body?.title==="string"?req.body.title.trim():"";
 const description=typeof req.body?.description==="string"?req.body.description.trim():"";
 const budget=Number(req.body?.budgetMinor);
 if(title.length<3||title.length>120||description.length<10||description.length>5000||!Number.isSafeInteger(budget)||budget<0||budget>100000000000)return res.status(422).json({success:false,message:"Provide a valid title, description and budgetMinor amount"});
 const currency=typeof req.body?.currency==="string"&&/^[A-Z]{3}$/.test(req.body.currency)?req.body.currency:"INR";
 const r=db.prepare("INSERT INTO brand_campaigns(brand_user_id,title,description,budget_minor,currency,status) VALUES(?,?,?,?,?,'draft')").run(req.user.id,title,description,budget,currency);
 const id=Number(r.lastInsertRowid);
 db.prepare("INSERT INTO admin_audit_logs(admin_user_id,action,details) VALUES(?,?,?)").run(req.user.id,"brand.campaign.created",JSON.stringify({campaignId:id}));
 res.status(201).json({success:true,campaignId:id,status:"draft"});
}catch(e){next(e);}});
router.get("/brands/campaigns",(req,res,next)=>{try{
 const p=pageArgs(req.query);if(!p)return res.status(422).json({success:false,message:"Invalid pagination"});
 const q=typeof req.query.q==="string"?req.query.q.trim().slice(0,100):"";
 const currency=typeof req.query.currency==="string"?req.query.currency.toUpperCase():"";
 const minRaw=req.query.minBudget===undefined?"":String(req.query.minBudget),maxRaw=req.query.maxBudget===undefined?"":String(req.query.maxBudget);
 if(currency&&!/^[A-Z]{3}$/.test(currency))return res.status(422).json({success:false,message:"Invalid currency filter"});
 if((minRaw&&!/^\d+$/.test(minRaw))||(maxRaw&&!/^\d+$/.test(maxRaw)))return res.status(422).json({success:false,message:"Budget filters must be non-negative minor-unit integers"});
 const where=["(c.status='open' OR c.brand_user_id=?)"],args=[req.user.id];
 if(q){where.push("(c.title LIKE ? ESCAPE '\\' OR c.description LIKE ? ESCAPE '\\')");const term="%"+q.replace(/[\\%_]/g,"\\$&")+"%";args.push(term,term);}
 if(currency){where.push("c.currency=?");args.push(currency);}
 if(minRaw){where.push("c.budget_minor>=?");args.push(Number(minRaw));}
 if(maxRaw){where.push("c.budget_minor<=?");args.push(Number(maxRaw));}
 const clause=where.join(" AND ");
 const total=db.prepare("SELECT COUNT(*) AS total FROM brand_campaigns c WHERE "+clause).get(...args).total;
 if(minRaw&&maxRaw&&Number(minRaw)>Number(maxRaw))return res.status(422).json({success:false,message:"Minimum budget cannot exceed maximum budget"});
 if((minRaw&&Number(minRaw)>100000000000)||(maxRaw&&Number(maxRaw)>100000000000))return res.status(422).json({success:false,message:"Budget filter is too large"});
 const campaigns=db.prepare("SELECT c.id,c.brand_user_id AS brandUserId,c.title,c.description,c.budget_minor AS budgetMinor,c.currency,c.status,c.created_at AS createdAt,COALESCE(cp.display_name,u.name) AS brandName,(SELECT COUNT(*) FROM brand_applications a WHERE a.campaign_id=c.id) AS applicationCount,EXISTS(SELECT 1 FROM brand_applications mine WHERE mine.campaign_id=c.id AND mine.creator_id=?) AS hasApplied FROM brand_campaigns c JOIN users u ON u.id=c.brand_user_id LEFT JOIN creator_profiles cp ON cp.user_id=u.id WHERE "+clause+" ORDER BY CASE WHEN c.status='open' THEN 0 ELSE 1 END,c.id DESC LIMIT ? OFFSET ?").all(req.user.id,...args,p.limit,p.offset);
 res.json({success:true,campaigns,pagination:{page:p.page,limit:p.limit,total,pages:Math.ceil(total/p.limit)},filters:{q,currency,minBudget:minRaw,maxBudget:maxRaw}});
}catch(e){next(e);}});
router.get("/brands/campaigns/:id",(req,res,next)=>{try{
 const id=campaignIdFrom(req,res);if(!id)return;
 const campaign=db.prepare("SELECT c.id,c.brand_user_id AS brandUserId,c.title,c.description,c.budget_minor AS budgetMinor,c.currency,c.status,c.created_at AS createdAt,COALESCE(cp.display_name,u.name) AS brandName,(SELECT COUNT(*) FROM brand_applications a WHERE a.campaign_id=c.id) AS applicationCount FROM brand_campaigns c JOIN users u ON u.id=c.brand_user_id LEFT JOIN creator_profiles cp ON cp.user_id=u.id WHERE c.id=? AND (c.status='open' OR c.brand_user_id=?)").get(id,req.user.id);
 if(!campaign)return res.status(404).json({success:false,message:"Campaign not found"});
 const mine=db.prepare("SELECT id,status,proposal,created_at AS createdAt FROM brand_applications WHERE campaign_id=? AND creator_id=?").get(id,req.user.id)||null;
 res.json({success:true,campaign,myApplication:mine});
}catch(e){next(e);}});
router.patch("/brands/campaigns/:id/status",(req,res,next)=>{try{
 const id=campaignIdFrom(req,res);if(!id)return;
 const status=req.body?.status;if(!["open","paused","closed"].includes(status))return res.status(422).json({success:false,message:"Status must be open, paused or closed"});
 const current=db.prepare("SELECT status FROM brand_campaigns WHERE id=? AND brand_user_id=?").get(id,req.user.id);
 if(!current)return res.status(404).json({success:false,message:"Campaign not found"});
 if(current.status==="closed")return res.status(409).json({success:false,message:"Closed campaigns cannot be reopened"});
 if(current.status===status)return res.json({success:true,status,unchanged:true});
 const allowedTransitions={draft:["open"],open:["paused","closed"],paused:["open","closed"]};
 if(!allowedTransitions[current.status]?.includes(status))return res.status(409).json({success:false,message:"Invalid campaign status transition"});
 const r=db.prepare("UPDATE brand_campaigns SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND brand_user_id=? AND status<>'closed'").run(status,id,req.user.id);
 if(!r.changes)return res.status(409).json({success:false,message:"Campaign status changed; refresh and try again"});
 db.prepare("INSERT INTO admin_audit_logs(admin_user_id,action,details) VALUES(?,?,?)").run(req.user.id,"brand.campaign.status",JSON.stringify({campaignId:id,from:current.status,to:status}));
 res.json({success:true,status});
}catch(e){next(e);}});
router.delete("/brands/campaigns/:id",(req,res,next)=>{try{
 const id=campaignIdFrom(req,res);if(!id)return;
 const r=db.prepare("DELETE FROM brand_campaigns WHERE id=? AND brand_user_id=? AND status='draft'").run(id,req.user.id);
 if(!r.changes)return res.status(409).json({success:false,message:"Only your draft campaigns can be deleted"});
 db.prepare("INSERT INTO admin_audit_logs(admin_user_id,action,details) VALUES(?,?,?)").run(req.user.id,"brand.campaign.deleted",JSON.stringify({campaignId:id}));
 res.json({success:true,deleted:true});
}catch(e){next(e);}});
router.post("/brands/campaigns/:id/applications",(req,res,next)=>{try{
 const id=campaignIdFrom(req,res);if(!id)return;
 const proposal=typeof req.body?.proposal==="string"?req.body.proposal.trim():"";
 if(proposal.length<10||proposal.length>3000)return res.status(422).json({success:false,message:"Proposal must be 10–3000 characters"});
 const campaign=db.prepare("SELECT id,brand_user_id FROM brand_campaigns WHERE id=? AND status='open'").get(id);
 if(!campaign)return res.status(404).json({success:false,message:"Open campaign not found"});
 if(campaign.brand_user_id===req.user.id)return res.status(403).json({success:false,message:"You cannot apply to your own campaign"});
 const r=db.prepare("INSERT OR IGNORE INTO brand_applications(campaign_id,creator_id,proposal) VALUES(?,?,?)").run(id,req.user.id,proposal);
 if(!r.changes)return res.status(409).json({success:false,message:"You have already applied"});
 notify(campaign.brand_user_id,req.user.id,"brand_application","campaign",id,"A creator applied to your brand campaign.");
 res.status(201).json({success:true,applicationId:Number(r.lastInsertRowid),status:"pending"});
}catch(e){next(e);}});
router.get("/brands/applications",(req,res,next)=>{try{
 const p=pageArgs(req.query);if(!p)return res.status(422).json({success:false,message:"Invalid pagination"});
 const status=typeof req.query.status==="string"?req.query.status:"";
 if(status&&!["pending","accepted","rejected","withdrawn"].includes(status))return res.status(422).json({success:false,message:"Invalid application status filter"});
 const where=["(a.creator_id=? OR c.brand_user_id=?)"],args=[req.user.id,req.user.id];
 if(status){where.push("a.status=?");args.push(status);}
 const clause=where.join(" AND ");
 const total=db.prepare("SELECT COUNT(*) AS total FROM brand_applications a JOIN brand_campaigns c ON c.id=a.campaign_id WHERE "+clause).get(...args).total;
 const applications=db.prepare("SELECT a.id,a.campaign_id AS campaignId,a.creator_id AS creatorId,a.proposal,a.status,a.created_at AS createdAt,a.updated_at AS updatedAt,c.title,c.brand_user_id AS brandUserId,COALESCE(cp.display_name,u.name) AS creatorName FROM brand_applications a JOIN brand_campaigns c ON c.id=a.campaign_id JOIN users u ON u.id=a.creator_id LEFT JOIN creator_profiles cp ON cp.user_id=u.id WHERE "+clause+" ORDER BY a.id DESC LIMIT ? OFFSET ?").all(...args,p.limit,p.offset);
 res.json({success:true,applications,pagination:{page:p.page,limit:p.limit,total,pages:Math.ceil(total/p.limit)}});
}catch(e){next(e);}});
router.patch("/brands/applications/:id",(req,res,next)=>{try{
 const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)return res.status(422).json({success:false,message:"Invalid application ID"});
 const status=req.body?.status;if(!["accepted","rejected","withdrawn"].includes(status))return res.status(422).json({success:false,message:"Invalid application status"});
 const own=db.prepare("SELECT a.id,a.creator_id,c.brand_user_id,a.status AS currentStatus,c.id AS campaignId,c.status AS campaignStatus FROM brand_applications a JOIN brand_campaigns c ON c.id=a.campaign_id WHERE a.id=?").get(id);
 if(!own)return res.status(404).json({success:false,message:"Application not found"});
 const isWithdrawal=status==="withdrawn";
 if(isWithdrawal?own.creator_id!==req.user.id:own.brand_user_id!==req.user.id)return res.status(403).json({success:false,message:"Not permitted"});
 if(own.currentStatus!=="pending")return res.status(409).json({success:false,message:"Only pending applications can be changed"});
 if(!isWithdrawal&&own.campaignStatus==="closed")return res.status(409).json({success:false,message:"Closed campaign applications cannot be reviewed"});
 const r=db.prepare("UPDATE brand_applications SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending'").run(status,id);
 if(!r.changes)return res.status(409).json({success:false,message:"Application was already updated"});
 if(!isWithdrawal)notify(own.creator_id,req.user.id,"brand_application","application",id,status==="accepted"?"Your brand campaign application was accepted.":"Your brand campaign application was rejected.");
 db.prepare("INSERT INTO admin_audit_logs(admin_user_id,action,details) VALUES(?,?,?)").run(req.user.id,"brand.application."+status,JSON.stringify({applicationId:id,campaignId:own.campaignId,creatorId:own.creator_id}));
 res.json({success:true,status});
}catch(e){next(e);}});
// STEP 16 — Transparent creator ledger and withdrawal workflow. No payment is marked paid here.
router.get("/creator/earnings",(req,res,next)=>{try{const entries=db.prepare("SELECT id,source_type AS sourceType,source_id AS sourceId,amount_minor AS amountMinor,currency,status,created_at AS createdAt FROM earnings_ledger WHERE creator_id=? ORDER BY id DESC LIMIT 200").all(req.user.id);const totals=db.prepare("SELECT currency,MAX(0,SUM(CASE WHEN status='available' THEN amount_minor ELSE 0 END)-COALESCE((SELECT SUM(w.amount_minor) FROM withdrawal_requests w WHERE w.creator_id=? AND w.currency=earnings_ledger.currency AND w.status IN ('pending','approved','paid')),0)) AS availableMinor,SUM(CASE WHEN status='pending' THEN amount_minor ELSE 0 END)+COALESCE((SELECT SUM(w.amount_minor) FROM withdrawal_requests w WHERE w.creator_id=? AND w.currency=earnings_ledger.currency AND w.status IN ('pending','approved')),0) AS pendingMinor,SUM(CASE WHEN status='paid' THEN amount_minor ELSE 0 END)+COALESCE((SELECT SUM(w.amount_minor) FROM withdrawal_requests w WHERE w.creator_id=? AND w.currency=earnings_ledger.currency AND w.status='paid'),0) AS paidMinor FROM earnings_ledger WHERE creator_id=? GROUP BY currency").all(req.user.id,req.user.id,req.user.id,req.user.id);res.json({success:true,entries,totals});}catch(e){next(e);}});
router.post("/creator/withdrawals",(req,res,next)=>{
 try {
  const amount=Number(req.body?.amountMinor);
  const currency=typeof req.body?.currency==="string"&&/^[A-Z]{3}$/.test(req.body.currency)?req.body.currency:"INR";
  if(!Number.isSafeInteger(amount)||amount<100||amount>100000000)return res.status(422).json({success:false,message:"Withdrawal must be at least 100 minor units"});
  // Serialize balance checks and reservation inserts so concurrent requests cannot spend the same balance.
  db.exec("BEGIN IMMEDIATE");
  try {
   const pending=db.prepare("SELECT 1 FROM withdrawal_requests WHERE creator_id=? AND status IN ('pending','approved') LIMIT 1").get(req.user.id);
   if(pending){db.exec("ROLLBACK");return res.status(409).json({success:false,message:"A withdrawal is already pending"});}
   const available=db.prepare("SELECT COALESCE((SELECT SUM(amount_minor) FROM earnings_ledger WHERE creator_id=? AND currency=? AND status='available'),0)-COALESCE((SELECT SUM(amount_minor) FROM withdrawal_requests WHERE creator_id=? AND currency=? AND status IN ('pending','approved','paid')),0) AS total").get(req.user.id,currency,req.user.id,currency).total;
   if(amount>available){db.exec("ROLLBACK");return res.status(422).json({success:false,message:"Insufficient available earnings"});}
   const r=db.prepare("INSERT INTO withdrawal_requests(creator_id,amount_minor,currency) VALUES(?,?,?)").run(req.user.id,amount,currency);
   const withdrawalId=Number(r.lastInsertRowid);
   db.prepare("INSERT INTO admin_audit_logs(admin_user_id,action,details) VALUES(?,?,?)").run(req.user.id,"finance.withdrawal.requested",JSON.stringify({withdrawalId,amountMinor:amount,currency}));
   db.exec("COMMIT");
   return res.status(201).json({success:true,withdrawalId,status:"pending"});
  } catch(error) {
   try{db.exec("ROLLBACK");}catch{}
   throw error;
  }
 } catch(e){next(e);}
});
router.get("/creator/withdrawals",(req,res,next)=>{try{const rows=db.prepare("SELECT id,amount_minor AS amountMinor,currency,status,admin_note AS adminNote,created_at AS createdAt,updated_at AS updatedAt FROM withdrawal_requests WHERE creator_id=? ORDER BY id DESC LIMIT 100").all(req.user.id);res.json({success:true,withdrawals:rows});}catch(e){next(e);}});
router.post("/admin/finance/earnings",requireRole("owner_admin"),(req,res,next)=>{try{const creatorId=Number(req.body?.creatorId),sourceType=typeof req.body?.sourceType==="string"?req.body.sourceType.trim().slice(0,40):"",sourceId=Number(req.body?.sourceId),amount=Number(req.body?.amountMinor),currency=typeof req.body?.currency==="string"&&/^[A-Z]{3}$/.test(req.body.currency)?req.body.currency:"INR";if(!Number.isSafeInteger(creatorId)||creatorId<1||!Number.isSafeInteger(sourceId)||sourceId<1||!sourceType||!Number.isSafeInteger(amount)||amount<1||amount>100000000)return res.status(422).json({success:false,message:"Invalid verified earnings entry"});if(!db.prepare("SELECT id FROM users WHERE id=? AND status='active'").get(creatorId))return res.status(404).json({success:false,message:"Creator account not found"});const r=db.prepare("INSERT OR IGNORE INTO earnings_ledger(creator_id,source_type,source_id,amount_minor,currency,status) VALUES(?,?,?,?,?,'available')").run(creatorId,sourceType,sourceId,amount,currency);if(!r.changes)return res.status(409).json({success:false,message:"This source has already been credited"});db.prepare("INSERT INTO admin_audit_logs(admin_user_id,action,details) VALUES(?,?,?)").run(req.user.id,"finance.earnings.credit",JSON.stringify({creatorId,sourceType,sourceId,amountMinor:amount,currency}));res.status(201).json({success:true,entryId:Number(r.lastInsertRowid),status:"available"});}catch(e){if(String(e.code||"").startsWith("SQLITE_CONSTRAINT"))return res.status(409).json({success:false,message:"This source has already been credited"});next(e);}});
router.get("/admin/finance/withdrawals",requireRole("owner_admin","admin"),(req,res,next)=>{try{const rows=db.prepare("SELECT w.id,w.creator_id AS creatorId,u.name,u.email,w.amount_minor AS amountMinor,w.currency,w.status,w.created_at AS createdAt FROM withdrawal_requests w JOIN users u ON u.id=w.creator_id ORDER BY w.id DESC LIMIT 200").all();res.json({success:true,withdrawals:rows});}catch(e){next(e);}});
router.patch("/admin/finance/withdrawals/:id",requireRole("owner_admin"),(req,res,next)=>{
 try {
  const id=Number(req.params.id),status=req.body?.status;
  const note=typeof req.body?.adminNote==="string"?req.body.adminNote.trim().slice(0,500):"";
  if(!Number.isSafeInteger(id)||id<1||!["approved","rejected"].includes(status))return res.status(422).json({success:false,message:"Invalid withdrawal ID or status"});
  db.exec("BEGIN IMMEDIATE");
  try {
   const current=db.prepare("SELECT creator_id,amount_minor,currency,status FROM withdrawal_requests WHERE id=?").get(id);
   if(!current||current.status!=="pending"){db.exec("ROLLBACK");return res.status(404).json({success:false,message:"Pending withdrawal not found"});}
   const r=db.prepare("UPDATE withdrawal_requests SET status=?,admin_note=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending'").run(status,note,id);
   if(!r.changes){db.exec("ROLLBACK");return res.status(409).json({success:false,message:"Withdrawal status changed; refresh and try again"});}
   db.prepare("INSERT INTO admin_audit_logs(admin_user_id,action,details) VALUES(?,?,?)").run(req.user.id,"finance.withdrawal."+status,JSON.stringify({withdrawalId:id,creatorId:current.creator_id,amountMinor:current.amount_minor,currency:current.currency,note}));
   db.exec("COMMIT");
   return res.json({success:true,status});
  } catch(error) {
   try{db.exec("ROLLBACK");}catch{}
   throw error;
  }
 }catch(e){next(e);}
});
module.exports=router;
