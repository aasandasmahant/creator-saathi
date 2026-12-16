# Step 13 — Private Chat Security Notes

## Implemented
- Authenticated API access for messaging and chat moderation.
- Conversation membership checks before reading or changing conversation data.
- Unique canonical pair records for one-to-one conversations, with a database constraint and serialized creation.
- Legacy direct conversations are reused and registered in the canonical pair table when opened again.
- Message body validation, pagination, incremental cursor retrieval, and a 30-message-per-minute per-user limit.
- New conversation creation is limited to 10 per minute per user.
- Block/unblock controls prevent new conversations and message sending between blocked users.
- Message edits and deletes are restricted to the original sender and a 15-minute window.
- Message reports are deduplicated and visible to authorized admins for audited review.
- Search results are limited to conversations the requesting user belongs to.
- The client refreshes the active conversation approximately every three seconds and displays typing state.

## Important limitations
- This is authenticated application-level privacy, not end-to-end encryption. The server and database can read message content.
- Three-second refresh is polling, not WebSocket push.
- Rate limits and typing state are in-process memory. They reset on restart and are not shared across multiple server instances.
- Message edit/delete currently replaces the message body; it is not a cryptographic erasure from backups or prior database snapshots.
- No attachment scanning, malware filtering, spam classifier, or external abuse moderation provider is integrated.
- Production deployment still requires HTTPS, strong secret management, restricted database/file permissions, backups, monitoring, retention policy, and an independent security review.

## Verification
The PR adds backend integration tests for outsider access denial, typing status, message edit ownership, duplicate reports, blocked messaging, deletion, and search isolation. The CI workflow must pass on the final commit before merge.
