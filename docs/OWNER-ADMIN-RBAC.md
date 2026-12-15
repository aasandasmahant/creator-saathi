# Owner Admin and RBAC — Step 6

## Roles
- `user` and `creator`: no admin API access.
- `admin`: read-only overview and paginated user list.
- `owner_admin`: admin read access plus user role/status management.

Public registration always creates `user`; client-supplied role fields are ignored.

## First Owner Admin bootstrap
1. Register the intended account normally.
2. On the trusted server shell, run:
   `OWNER_ADMIN_BOOTSTRAP_ENABLED=true npm run admin:bootstrap-owner -- owner@example.com --confirm`
3. The command requires an existing active user, refuses if an Owner Admin already exists, and writes an audit record.
4. Remove the bootstrap flag after success. This is a CLI-only operation, never an HTTP endpoint.

## API
- `GET /api/admin/me`
- `GET /api/admin/overview`
- `GET /api/admin/users?page=1&limit=20`
- `PATCH /api/admin/users/:id/role` body `{"role":"user|creator|admin"}` — Owner Admin only.
- `PATCH /api/admin/users/:id/status` body `{"status":"active|suspended"}` — Owner Admin only.

Owner Admin cannot change their own role/status, modify another Owner Admin, or assign Owner Admin through HTTP. Changes are recorded in `admin_audit_logs`.
