# Step 14 — Notification Center

## Implemented
- Follow, comment, private-message, and brand-campaign application/decision notifications.
- Authenticated inbox with pagination, unread filtering, and category filtering.
- Unread count endpoint and header badge refresh.
- Mark one or all notifications read.
- Archive, delete, clear read notifications, and bulk read/archive/delete (up to 100 unique IDs).
- Per-user in-app preferences for follow, comment, message, brand application, and system categories.
- Preference-aware notification creation and duplicate-follow suppression.
- Recipient ownership enforced on every notification list and mutation.
- SQLite migration for archived notifications and notification preferences.
- Integration coverage for preferences, suppression, bulk actions, archive, pagination boundaries, and cross-user access.

## Delivery boundaries
Only in-app notification delivery is active. Email and push fields are reserved but no email, SMS, or push provider is connected. No external delivery is claimed.

Migration note: the archive index is created only after the backward-compatible `archived_at` column migration, so existing SQLite databases can start safely.
