# Lumen API (ASP.NET Core 10)

REST API for the Lumen personal-finance app. JWT access tokens + rotating refresh tokens, EF Core, soft delete, per-user data isolation, audit log.

## Run
```bash
cd Lumen.Api
dotnet run            # http://localhost:5073  (Development: SQLite file in App_Data/, dev JWT key)
```
- Health: `GET /health` · OpenAPI JSON (Development): `GET /openapi/v1.json`
- Register with `"seedSample": true` to get demo accounts, transactions, budgets, goals.

## Database provider
`appsettings.json` → `Database:Provider` = `Sqlite` | `Postgres` | `SqlServer`, plus `ConnectionStrings:Default`.
Schema is created with `EnsureCreated` (dev). For Postgres/SQL Server production, generate and apply EF migrations.

## Production settings (environment variables)
`Jwt__Key` (>= 32 chars, required), `ConnectionStrings__Default`, `Database__Provider`, `Cors__Origins__0`, `Storage__Path`.

## Main endpoints (all under /api, Bearer auth except /auth/*)
auth: `POST register|login|refresh|logout` · me: `GET/PUT /me`, `POST /me/password`, `GET /me/sessions`, `GET /me/audit`, `DELETE /me`
accounts, categories, transactions (filter/sort/page, restore, duplicate, bulk-delete, bulk-category, import, attachments),
budgets, goals (+contributions), recurring (+confirm/skip/process), debts (+payments, schedule),
reports: `summary`, `by-category`, `series`, `net-worth`, `dashboard` · notifications.

## Rules enforced server-side
Income raises / expense lowers balance; transfer moves money between own accounts and is never income/expense;
balances are derived from the ledger (never stored); manual corrections are kept as adjustment history;
deleting is soft and undoable; every row is scoped to its owner.
