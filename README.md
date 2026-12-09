# Office Attendance Tracker (ATS)

A full-stack attendance system for **Nexa Technologies** (fictional demo company). Attendance comes from
the **monthly timesheets the HR admin imports** (Excel, CSV or PDF); there is no check-in or check-out in
the app. Employees see their own attendance, managers monitor their reporting line, and administrators get
organisation-wide analytics, management screens and an audit trail. Every number on every dashboard is
computed by the backend from database records.

| | |
|---|---|
| Frontend | React 19, Vite 8, TypeScript, Tailwind CSS 4, React Router 7, TanStack Query 5, React Hook Form + Zod, Recharts 3, Lucide |
| Backend | ASP.NET Core (.NET 10), EF Core 10 (Npgsql / SQLite), Argon2id, ClosedXML, PdfPig — in `backend/` |
| Database | PostgreSQL 16+ (SQLite for local development) |
| Tests | xUnit + FluentAssertions (backend), Vitest + Testing Library (frontend) |

More detail:
* [backend/README.md](backend/README.md): the API (configuration, database commands, container, tests).

The backend was originally written in Python (FastAPI) and has been replaced by the .NET API with identical
behaviour.

## Features

* **Timesheet imports** (HR admin)
  * Upload the month's timesheet as Excel (.xlsx / .xls), CSV / TSV / TXT or a PDF of the sheet; preview,
    then import. The month's sheet of a workbook is found automatically, swapped dates are corrected, and
    unknown employee IDs can be added in one step.
  * A committed timesheet covers its months (up to the day before the import) for the people in it: their
    scheduled days in that period that are not in the file are absent; a month not imported yet shows
    "No timesheet", not absent. A partial file never marks anyone else absent.
  * HR can override a single day (Office / WFH / Leave …), audited.
* **Employee dashboard**
  * Greeting, shift, and how far the imported timesheets reach.
  * Summary cards: present, absent, WFH days, office hours (when the timesheet has hours), average per
    day, attendance %. Days listed without hours count as present with hours "not recorded".
  * Monthly calendar with each day's timesheet entry.
  * Charts: office days by month against the target, daily office hours, status distribution, actual vs
    required hours (the hours charts only when the timesheets have hours).
  * Export my attendance as a PDF report (branding set in the backend settings), an Excel workbook or CSV.
  * Filterable, paginated history. Attendance is office presence; WFH days are working days but not
    office attendance; leave only comes from timesheets or HR overrides (no leave requests).
* **Manager dashboard** (whole reporting subtree)
  * Today's snapshot cards: categories are mutually exclusive and clickable as filters.
  * Daily stacked attendance and weekly/monthly trends.
  * Employee-wise hours and attendance comparisons.
  * Team table with search, status filter, sorting and pagination.
  * Exceptions list: absences, late arrivals and short hours (the last two need times or hours in the timesheet).
  * Drill-down to any employee and day.
  * CSV exports.
* **Admin**
  * Organisation overview with department, manager, distribution and office-hours comparisons.
  * People & departments: department-wise reporting trees synced from Microsoft Entra ID, with search, a detail
    panel, and department and manager dashboards.
  * Employee, schedule, holiday and policy management with server-side safeguards.
  * Searchable audit log and all reports.
* **Security**
  * HttpOnly session cookies and CSRF tokens.
  * Argon2id passwords and login throttling.
  * Role and reporting-scope authorization on every endpoint and export.
  * Secure-by-default production config and audited changes.
* Responsive layout, keyboard-accessible controls, light/dark/system theme, and a table view for
  every chart.

## Repository layout

```
ATS/
├── backend/                    The API (ASP.NET Core, .NET 10)
│   ├── src/ATS.Api/            Controllers, middleware, Program.cs (management commands too)
│   ├── src/ATS.Application/    Services: attendance + WFO rules use, timesheet import, reports, scope, settings
│   ├── src/ATS.Domain/         Entities, enums and the pure attendance / WFO rule engines
│   ├── src/ATS.Infrastructure/ EF Core (PostgreSQL / SQLite), migrations, file readers, exports, Argon2, Entra ID
│   ├── tests/ATS.Tests/        xUnit suite
│   ├── config/                 wfo_mapping.json (accepted column names and work-mode words)
│   ├── data/                   Local only, git-ignored: SQLite database, backups/, branding/ (report logo)
│   ├── Dockerfile              Container image of the API
│   └── .env.example            PostgreSQL profile · .env.sqlite.example: local SQLite profile
├── frontend/
│   └── src/
│       ├── pages/          One file per screen (admin/ and wfo/ grouped)
│       ├── components/     attendance/, charts/, wfo/, layout/, ui/ (shared building blocks)
│       ├── lib/            API client, queries, types, formatting, dates
│       ├── auth/  hooks/   Sign-in state, URL filter state
│       └── test/           Vitest suite
├── azure-pipelines.yml CI for Azure DevOps (API tests on PostgreSQL 16, container image, frontend)
├── docker-compose.yml  Optional PostgreSQL
├── .env.example        Variables for docker compose
└── README.md
```

## Quick start (daily use)

Two PowerShell windows, with `backend\.env` configured (see below):

```powershell
# Window 1 — API (http://127.0.0.1:8001)
cd C:\Dev\ATS\backend
dotnet run --project src\ATS.Api

# Window 2 — Frontend (http://localhost:5173)
cd C:\Dev\ATS\frontend
npm run dev
```

Open http://localhost:5173. `Ctrl+C` stops each one.

## Choosing a database

The database is always selected **explicitly**:
* There is no default database. The API refuses to start without `DATABASE_URL`.
* It never falls back from PostgreSQL to SQLite, or the reverse.
* It never creates a database implicitly.

| | Local development: SQLite | Deployment and verification: PostgreSQL |
|---|---|---|
| Env file | `backend\.env.sqlite` (template `.env.sqlite.example`), selected with `ATS_ENV_FILE=.env.sqlite` | `backend\.env` (template `.env.example`), loaded by default |
| Database | `backend\data\ats-dev.sqlite3` | PostgreSQL 16+ (Docker Compose or a server) |
| Start | `$env:ATS_ENV_FILE = ".env.sqlite"; dotnet run --project src\ATS.Api` | `dotnet run --project src\ATS.Api` with `backend\.env` |
| Overlap protection | service-level checks | service-level checks **plus** the `btree_gist` exclusion constraint |

* The API logs the selected database and env file on startup, e.g.
  `database: postgresql ats@localhost:5432/ats (env file: C:\Dev\ATS\backend\.env)`.
* An environment variable `DATABASE_URL` overrides any env file. Unset it when using a profile.

Prerequisites:
* .NET SDK 10.0.404 or later 10.0 (`backend\global.json`)
* Node.js 20.19+ (LTS)
* PostgreSQL 16+ (or Docker Desktop), for the PostgreSQL path only

Install dependencies once:

```powershell
cd C:\Dev\ATS\backend
dotnet restore ATS.sln
copy .env.example .env      # then set DATABASE_URL and SECRET_KEY (any random value of 32+ characters)
cd ..\frontend
npm install
copy .env.example .env      # optional: the defaults already point at the API on port 8001
```

## Option 1 — Local development with SQLite

No PostgreSQL needed. Two terminals.

### One-time profile setup

```powershell
cd C:\Dev\ATS\backend
copy .env.sqlite.example .env.sqlite
# Edit .env.sqlite: set SECRET_KEY (any random value of 32+ characters)
# and SEED_ADMIN_PASSWORD / SEED_DEMO_PASSWORD if you want demo data.
```

`DATABASE_URL=sqlite:///data/ats-dev.sqlite3` is resolved against `backend\`, whatever your
current directory is.

### Terminal 1 — API (http://127.0.0.1:8001)

```powershell
cd C:\Dev\ATS\backend
$env:ATS_ENV_FILE = ".env.sqlite"
New-Item -ItemType Directory -Force data | Out-Null   # first time only: migrate needs the folder
dotnet run --project src\ATS.Api -- migrate     # first time only (creates data\ats-dev.sqlite3)
dotnet run --project src\ATS.Api -- seed        # optional demo data
dotnet run --project src\ATS.Api
```

* `ATS_ENV_FILE` applies to this window only; a new window uses `backend\.env` (PostgreSQL) again.
* Make sure no `DATABASE_URL` environment variable is set (`Remove-Item Env:DATABASE_URL`): it would override the profile.
* Only `migrate` touches the schema: it creates the file or applies pending migrations, nothing else. A SQLite file
  created by the former Python backend is refused by `migrate`; adopt it once with `dotnet run --project src\ATS.Api -- ef-baseline`.

If the SQLite file is missing or has no schema, the API stops with instructions instead of
silently creating an empty database.

### Terminal 2 — Frontend (http://localhost:5173)

```powershell
cd C:\Dev\ATS\frontend
npm run dev
```

## Option 2 — PostgreSQL (deployment and verification)

Configure `backend\.env` from `backend\.env.example` with a PostgreSQL `DATABASE_URL`.
Don't set `ATS_ENV_FILE`.

### Terminal 1 — Database

**Option A: Docker** (uses the root `.env`):

```powershell
cd C:\Dev\ATS
copy .env.example .env      # then set POSTGRES_PASSWORD
docker compose up -d db
docker compose ps           # wait for "healthy"
docker compose exec db createdb -U ats ats_test   # once: the disposable database for the PostgreSQL tests
```

**Option B: local PostgreSQL.** In `psql` as a superuser:

```sql
CREATE ROLE ats LOGIN PASSWORD 'choose-a-db-password';
CREATE DATABASE ats OWNER ats;
CREATE DATABASE ats_test OWNER ats;   -- for the PostgreSQL integration tests
```

### Terminal 2 — API (http://127.0.0.1:8001)

```powershell
cd C:\Dev\ATS\backend
Remove-Item Env:ATS_ENV_FILE -ErrorAction SilentlyContinue   # use backend\.env
dotnet run --project src\ATS.Api -- migrate      # new database only (an existing one: see ef-baseline in backend/README.md)
dotnet run --project src\ATS.Api -- seed         # optional: demo data (development only)
dotnet run --project src\ATS.Api
```

* API docs: http://127.0.0.1:8001/api/docs
* Health checks: http://127.0.0.1:8001/api/health and http://127.0.0.1:8001/api/health/db
  (the latter returns `{"database": "sqlite"}` or `{"database": "postgresql"}`)

### Terminal 3 — Frontend

As in Option 1: `cd C:\Dev\ATS\frontend; npm run dev`, then open http://localhost:5173.

### Verifying PostgreSQL

Run the full API suite, including the PostgreSQL integration tests, against a **disposable**
database whose name contains `test` (see [Tests](#tests)).

## Demo users

`dotnet run --project src\ATS.Api -- seed` (in `backend\`) creates the users below. It also imports one demo
timesheet per month for the last ~75 days (office days, WFH, leave, absences, in / out times, a night shift) through
the real upload pipeline, so the uploads appear under *Import timesheets*. All dates are relative to the current day.

| Name | Role | Email | Reports to |
|---|---|---|---|
| System Administrator | HR admin (`ADMIN`, not counted in statistics) | value of `SEED_ADMIN_EMAIL` | — |
| Vikram Desai | MANAGER, Operations (COO) | vikram.desai@nexa.example | — |
| Priya Sharma | MANAGER, AI Engineering | priya.sharma@nexa.example | Vikram Desai |
| Anil Kumar | MANAGER, Software Engineering | anil.kumar@nexa.example | Vikram Desai |
| Meera Nair | MANAGER, Human Resources | meera.nair@nexa.example | — |
| Rahul Reddy, Sneha Rao, Farah Khan, Neha Joshi | EMPLOYEE, AI Engineering | firstname.lastname@nexa.example | Priya Sharma |
| Arjun Kumar, Ananya Sharma, Rohan Gupta (night shift), Vivek Singh | EMPLOYEE, Software Engineering | … | Anil Kumar |
| Divya Menon | EMPLOYEE, Human Resources | divya.menon@nexa.example | Meera Nair |
| Kiran Patel | EMPLOYEE, Operations (Mon–Sat schedule) | kiran.patel@nexa.example | Vikram Desai |

That is 10 employees. Every tracked person also gets a demo device MAC (`users.wifi_identity`, in the
locally administered `02:a7:5e:…` range) and a demo Entra object id (`users.graph_user_id`) for the
automatic-attendance collectors. The seed fills these only where they are empty.

Passwords:
* The admin uses `SEED_ADMIN_PASSWORD`; everyone else uses `SEED_DEMO_PASSWORD`, both read from
  the selected env file (`backend\.env`, or `.env.sqlite` with the SQLite profile).
* Nothing is hard-coded, and the seed refuses to run without them or in production.
* The seed is idempotent. Re-running never duplicates people or attendance.
* `seed --reset-demo` removes the demo timesheets and imports them again relative to today.
* `--reset-passwords` re-applies the passwords from the env file.

**Production / real deployments**: don't seed. Create the first administrator interactively;
the password is prompted, not passed on the command line:

```powershell
cd C:\Dev\ATS\backend
dotnet run --project src\ATS.Api -- create-admin --email admin@yourcompany.com --name "Jane Doe" --code ADM001
```

## WFO (work from office) tracking

Every employee-day gets a work mode: Office, WFH, Leave, Holiday or Weekly off. Monthly WFO days, WFO %,
weekly progress ("2 of 3 days") and policy compliance are computed from those days.

* **Signals**, highest priority first: an Admin override; the work-mode column of an imported timesheet; badge /
  swipe rows; office Wi-Fi. A timesheet with only ID and date is a presence list: every listed day is Office.
* **Pages:** *Office days* (everyone), *Team office days* (managers), *Org office days* and *Import timesheets*
  (admin, with Excel export and day overrides).
* **Imports:** Excel, CSV or PDF with a preview first. Accepted header names and
  values are in `backend/config/wfo_mapping.json`.
* **Policy:** 3 office days a week, 12 a month, at least 4 h in the office for a day to count (editable).

The full API list is in the API docs (http://127.0.0.1:8001/api/docs). After changing schedules or
holidays, recompute stored work modes with:

```powershell
cd C:\Dev\ATS\backend
dotnet run --project src\ATS.Api -- wfo-refresh --from 2026-10-01 --to 2026-10-31
```

## Signing in

Three methods, each switched on by configuration. The login page shows only the enabled ones
(`GET /api/auth/providers`).

| Method | Turn on with | Use |
|---|---|---|
| **Microsoft Entra ID** | `ENTRA_*` variables | The target for everyone. People must already exist in the app (HR adds them); the first Microsoft sign-in links their Entra object id, after that they are matched by it. Roles stay managed in the app |
| Email + password | `PASSWORD_LOGIN_ENABLED=true` (default) | Until the Entra app registration is live |
| Dev bypass | `DEV_LOGIN_ENABLED=true` | Local testing: pick any active user by email, no password. Audited as method `dev`; impossible in production |

Entra app registration (done by IT): platform **Web**, redirect URI
`https://<your host>/api/auth/entra/callback` (development through the Vite proxy:
`http://localhost:5173/api/auth/entra/callback`), a client secret, and the delegated scopes
`openid profile email`. The app checks the ID token's signature against the tenant's published keys,
plus issuer, audience, expiry, nonce and tenant. It uses PKCE and a short-lived signed cookie for
`state` and `nonce`.

Try the dev bypass locally:

```powershell
cd C:\Dev\ATS\backend
$env:DEV_LOGIN_ENABLED = "true"
dotnet run --project src\ATS.Api
```

## People & departments (from Microsoft Entra ID)

*Administration → People & departments* (`/admin/organisation`, HR admin) replaces the former *Hierarchy* and
*Departments* pages: departments with their reporting trees (head on top, managers marked, expand / collapse), a
department filter, search by name, employee ID or job title, summary cards, and a detail panel per person (job title,
department, email, manager, office location, photo, links to their attendance and team dashboard).

Microsoft Entra ID owns the structure. *Sync from Microsoft* (or `DIRECTORY_SYNC_MINUTES`) reads every enabled member
account through Microsoft Graph and, for each app user it matches (Entra object id, else email, then links the object
id), sets the name, job title, department and manager. Departments are created from Entra's department names (blank →
*Unassigned*); a department's head is the one person at the top of its tree. Reporting cycles are cut. With
`DIRECTORY_CREATE_USERS=true` (the templates' default) a directory account with no app account yet is **added** as an
`EMPLOYEE`: email, name and Entra employee ID (or `AAD-<object id>`) from Azure, joining date from the Entra hire date
(else the sync day), linked to the Microsoft account and **without a password**, so they sign in with Microsoft only (HR can
still set a password on the *Employees* page). Nobody is deleted, deactivated or demoted; someone who gains reports
becomes `MANAGER` so their team scope works. Every change is audited (`via: directory_sync`). Office location and photos are read live per person
(cached 15 minutes); the browser never receives a Microsoft token.

**Only India:** `DIRECTORY_COUNTRIES=India,IN` (the default in the env templates) limits all of this to accounts whose
Entra **Country/region** (`country`, e.g. `India`) or **Usage location** (`usageLocation`, e.g. `IN`) matches, ignoring
case. Everyone else in the tenant is ignored: they are not matched, their departments are not created, they are not
listed as unmatched, and no details or photo are shown for them; the sync report only counts them. Leave it empty for the
whole tenant. Ask IT to fill *Country/region* or *Usage location* for every India employee: an account with neither set
is treated as outside India.

Setup by IT, on the same app registration as sign-in (`ENTRA_*`): **API permissions → Microsoft Graph → Application
permissions → `User.Read.All`**, then **Grant admin consent**. Without it the sync answers *Microsoft Graph refused
access*. Department editing in the app is gone from the UI (the API endpoints remain); change departments and managers
in Entra ID, then sync. Edits on the *Employees* page to department or manager are overwritten by the next sync.

## Environment variables

The API reads one env file: `backend\.env` by default, or the file named by `ATS_ENV_FILE`
(absolute, or relative to `backend\`; it must exist). Real environment variables take precedence
over the file. Templates: `backend\.env.example` (PostgreSQL) and `backend\.env.sqlite.example`
(local SQLite).

| Variable | Default | Notes |
|---|---|---|
| `ATS_ENV_FILE` | `backend\.env` | Set as a real environment variable to select a profile, e.g. `.env.sqlite` |
| `APP_ENV` | `development` | `production` enables strict checks (strong secret, secure cookies, no wildcard CORS) |
| `DATABASE_URL` | **required, no default** | PostgreSQL: `postgresql://ats:<password>@localhost:5432/ats` (`postgresql+psycopg://` also accepted). SQLite: `sqlite:///data/ats-dev.sqlite3` (relative to the env file's folder) |
| `SECRET_KEY` | — | ≥ 32 random chars; HMAC key for session tokens. If empty in development, an ephemeral key is used (sessions reset on restart) |
| `OFFICE_TIMEZONE` | `Asia/Kolkata` | IANA zone for workday boundaries and display |
| `SESSION_IDLE_MINUTES` / `SESSION_ABSOLUTE_HOURS` | 120 / 12 | Session expiry |
| `COOKIE_SECURE` / `COOKIE_SAMESITE` / `COOKIE_DOMAIN` | auto / `lax` / — | `COOKIE_SECURE` is true in production |
| `CORS_ORIGINS` | `http://localhost:5173` | Comma-separated |
| `LOGIN_MAX_FAILURES` / `LOGIN_WINDOW_MINUTES` | 5 / 15 | Brute-force throttling |
| `TRUST_PROXY_HEADERS` | `false` | Only behind a trusted reverse proxy |
| `WFO_MAPPING_FILE` | bundled `config\wfo_mapping.json` | Accepted header names and work-mode / badge values for WFO imports (relative to the env file's folder) |
| `REPORT_COMPANY_NAME` / `REPORT_LOGO_FILE` / `REPORT_BRAND_COLOR` / `REPORT_ACCENT_COLOR` | — | Branding of the PDF / Excel exports (keep the logo in `backend\data\`, outside git) |
| `PASSWORD_LOGIN_ENABLED` | `true` | Email/password sign-in. Turn off once Microsoft sign-in is live |
| `ENTRA_TENANT_ID` / `ENTRA_CLIENT_ID` / `ENTRA_CLIENT_SECRET` / `ENTRA_REDIRECT_URI` | — | Microsoft Entra ID sign-in; set all four or none. See [Signing in](#signing-in) |
| `ENTRA_AUTHORITY` | `https://login.microsoftonline.com` | Only for sovereign clouds |
| `DIRECTORY_SYNC_MINUTES` | `0` | Automatic organisation sync from Microsoft Graph every N minutes (5–10080); `0` = only the *Sync from Microsoft* button. Needs the `ENTRA_*` settings. See [People & departments](#people--departments-from-microsoft-entra-id) |
| `DIRECTORY_COUNTRIES` | empty (templates: `India,IN`) | Comma-separated countries: only Entra accounts whose `country` or `usageLocation` matches are synced or shown with Microsoft details. Empty = the whole tenant |
| `DIRECTORY_CREATE_USERS` | `false` (templates: `true`) | The sync adds directory accounts (within `DIRECTORY_COUNTRIES`) that have no app account, as employees who sign in with Microsoft. `false` = HR adds people and the sync only updates them |
| `GRAPH_BASE_URL` | `https://graph.microsoft.com` | Only for sovereign clouds |
| `DEV_LOGIN_ENABLED` | `false` | Local testing only: sign in as any active user without a password. Refused when `APP_ENV=production` |
| `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` / `SEED_DEMO_PASSWORD` | — | Demo seed only |
| `LOG_LEVEL` | `INFO` | `DEBUG`, `INFO`, `WARNING`, `ERROR` |

PostgreSQL connections time out after 10 seconds; the API then answers 503 instead of hanging.

`frontend\.env`:

| Variable | Default |
|---|---|
| `VITE_API_BASE_URL` | `/api` |
| `VITE_DEV_BACKEND_URL` | `http://127.0.0.1:8001` |
| `VITE_DASHBOARD_REFRESH_MS` | `30000` (`0` disables polling) |

Root `.env` is used by Docker Compose only: `POSTGRES_USER`, `POSTGRES_PASSWORD`,
`POSTGRES_DB`, `POSTGRES_PORT`.

## Tests

The API suite runs on temporary SQLite files by default. The PostgreSQL integration tests (`[PostgresFact]`) are
**reported as skipped** without a PostgreSQL test database; `ATS_REQUIRE_POSTGRES=1` (as in CI) makes
a missing database an error. They cover the `btree_gist` exclusion constraint, the partial unique index, check
constraints, transaction rollback of a timesheet commit, timezone-independent timestamps, the recursive-CTE reporting
scope, API scope checks and the migrated schema.

```powershell
# API, SQLite (PostgreSQL tests are skipped)
cd C:\Dev\ATS\backend
dotnet test ATS.sln

# API against PostgreSQL: everything, with missing PostgreSQL treated as an error.
# The database is WIPED and its name must contain "test".
$env:ATS_TEST_POSTGRES_URL = "postgresql://ats:<password>@localhost:5432/ats_test"
$env:ATS_REQUIRE_POSTGRES = "1"
dotnet test ATS.sln
Remove-Item Env:ATS_TEST_POSTGRES_URL, Env:ATS_REQUIRE_POSTGRES

# Frontend
cd C:\Dev\ATS\frontend
npm test
npm run typecheck
npm run build
```

The browser suite runs against the production frontend with mocked API responses. From `frontend/`, build
with `VITE_API_BASE_URL=/api`, install Chromium with `npx playwright install chromium`, and run
`npm run test:browser`. Azure Pipelines runs the suite and checks the initial JavaScript budget with
`npm run check:bundle`.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Port 5173 is already in use` | Vite uses a strict port. Stop the other process, or set `VITE_PORT=5174` in `frontend\.env` and add that origin to `CORS_ORIGINS`. |
| Port 8001 busy | Start the API with `$env:URLS = "http://127.0.0.1:8002"` and set `VITE_DEV_BACKEND_URL=http://127.0.0.1:8002` in `frontend\.env`. |
| Find the process holding a port | `Get-NetTCPConnection -LocalPort 8001 -State Listen \| Select OwningProcess` |
| "Unable to reach the attendance service" in the browser | The API isn't running, or the frontend proxy points elsewhere (`VITE_DEV_BACKEND_URL` in `frontend\.env`; restart `npm run dev` after changing it). Check `http://127.0.0.1:8001/api/health`. |
| `DATABASE_URL is not set and there is no default database` | No env file was found and no variable is set. Create `backend\.env` (PostgreSQL), or select the SQLite profile (`$env:ATS_ENV_FILE = ".env.sqlite"`). |
| `Startup refused: ATS_ENV_FILE points to '…', which does not exist` | An old `ATS_ENV_FILE` variable points to a moved file. Remove it (`[Environment]::SetEnvironmentVariable("ATS_ENV_FILE", $null, "User")`, then a new window) to use `backend\.env`. |
| `SQLite database file not found` / `has no application schema` | The SQLite profile points at a missing or empty file. Run `dotnet run --project src\ATS.Api -- migrate` with that profile selected. Nothing is created automatically. |
| `/api/health/db` returns 503 | The configured PostgreSQL is down, or `DATABASE_URL` is wrong. There is deliberately no SQLite fallback; check `docker compose ps` or your PostgreSQL service, or use the SQLite profile. |
| API uses PostgreSQL although you wanted SQLite | A `DATABASE_URL` environment variable overrides the env file (`Remove-Item Env:DATABASE_URL`), or `ATS_ENV_FILE` isn't set. Check the `database:` line in the startup log. |
| `password authentication failed` | The password in `DATABASE_URL` doesn't match the role. With Docker, the password is fixed when the volume is first created; run `docker compose down -v` to recreate it (this deletes data). |
| `permission denied to create extension "btree_gist"` | Use PostgreSQL 13+, where it is a trusted extension, or run `CREATE EXTENSION btree_gist;` once as a superuser in the `ats` database. |
| Docker Desktop fails to start | Docker Desktop needs WSL 2 (`wsl --install`) or Hyper-V. Otherwise install PostgreSQL natively (Option B). |
| Signed out unexpectedly | Sessions expire after 2 h idle or 12 h total. In development without `SECRET_KEY`, every API restart also signs everyone out. |
| HTTP 429 on login | Too many failed attempts; wait 15 minutes (`LOGIN_WINDOW_MINUTES`). |
| Dashboards empty / "No timesheet" | No timesheet covers the period yet (import it under Admin → Import timesheets), or no schedule covers those days (Admin → Schedules). |

## Known limitations

* Attendance is only as accurate as the imported timesheets; the app does not record or verify presence.
* A timesheet's period is inferred (whole months up to the day before the import). For the people in a
  partial file of a past month, the days not in it count as absent; import the complete month.
* Hours come from the timesheet (an hours column or in / out times); a presence list without them gives
  "not recorded" hours. There is no break deduction.
* A PDF must contain text (exported or printed from Excel); scanned images are refused. `.ods` files must be
  saved as Excel or CSV first.
* The check-in, session and correction tables from earlier versions are kept, unused.
* Login throttling is per email/IP in the database. There is no CAPTCHA or account-lockout
  notification.
* Dashboards compute statistics in the API process, with an in-memory record cache (at most about
  1,000,000 day records); thousands of employees over long ranges take a few seconds per page.
* Notifications (email/Slack) and multi-location holiday calendars
  are out of scope for this version.
