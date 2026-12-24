# Service Desk – Customer and Service Request Management (SE-03)

A small web app for a field-service company. Intake staff register customers and log service
requests, a coordinator assigns them to a qualified technician, and the technician resolves them.
Every request has a deadline based on its priority, and every change is written to its history.

- **Client:** React (Vite) in [`client/`](client/)
- **Server:** Express REST API in [`server/`](server/)
- **Database:** PostgreSQL 16 (embedded, runs from `npm`, nothing to install)

## Documents

| Document | What it covers |
|---|---|
| [docs/er-diagram.md](docs/er-diagram.md) | ER diagram and table notes |
| [docs/permissions.md](docs/permissions.md) | Permission matrix (who can do what) |
| [docs/lifecycle.md](docs/lifecycle.md) | Request lifecycle and SLA rules |
| [docs/api.md](docs/api.md) | API reference with examples |
| [docs/testing.md](docs/testing.md) | Test evidence and requirement mapping |
| [docs/test-output.txt](docs/test-output.txt) | Full output of the last `npm test` run |
| [docs/design-notes.md](docs/design-notes.md) | Assumptions, limitations, technology choices |

## Versions used

| Tool | Version |
|---|---|
| Node.js | 24.20.0 (Vite needs 20.19+ or 22.12+) |
| npm | 11.19.0 |
| PostgreSQL | 16.16 (from the `embedded-postgres` package) |
| Express | 5.3.0 |
| React | 19.3.1 |
| Vite | 8.4.5 |
| Other server packages | pg 8.23, zod 4.6, jsonwebtoken 9.0, bcryptjs 3.0, cors 2.8, dotenv 18.0 |
| Test tools | Node built-in test runner (`node:test`), supertest 7.3 |

Developed and tested on Windows 11.

## Setup

You need Node.js 22.12 or newer and Git. PostgreSQL is downloaded by npm, so no separate install.

```bash
git clone <repository link>
cd service-desk

# server
cd server
npm install
cp .env.example .env        # Windows cmd: copy .env.example .env
```

Open `server/.env` and set `JWT_SECRET` to any long random text.

| Variable | Meaning | Example |
|---|---|---|
| `DATABASE_URL` | Main database | `postgres://app:app@localhost:5433/servicedesk` |
| `JWT_SECRET` | Key used to sign login tokens | any long random text |
| `PORT` | API port | `4000` |
| `DEMO_CLOCK` | `true` adds `/demo/clock` so time can be moved forward in a demo | `true` |

```bash
# client (in a second terminal)
cd client
npm install
```

## Running

Use three terminals:

```bash
# 1. database (keep this window open; Ctrl+C stops it)
cd server
npm run db:start

# 2. create the tables and demo data, then start the API on http://localhost:4000
cd server
npm run db:reset
npm start

# 3. web app on http://localhost:5173
cd client
npm run dev
```

The client calls `http://localhost:4000` by default. To use another address, set
`VITE_API_URL` before `npm run dev`.

## Demo logins

All demo users are fictional and share the password **`Demo@1234`**.

| Username | Name | Role | Skills |
|---|---|---|---|
| `intake` | Ishara | Intake | – |
| `coord` | Chamod | Coordinator | – |
| `tech1` | Kamal | Technician | electrical, network |
| `tech2` | Nimal | Technician | plumbing, hvac |
| `tech3` | Saman | Technician | network, plumbing |

## Seed data

`npm run db:reset` (in `server/`) deletes all tables, creates them again from
[`server/db/schema.sql`](server/db/schema.sql) and adds the demo data from
[`server/db/seed.js`](server/db/seed.js):

- the 5 users above (two technicians share the network skill, so reassigning can be shown)
- 3 customers (`CUS-00001` to `CUS-00003`) with 4 service locations and a contact for each
- 4 requests, timed against the moment you run the reset so the SLA edge cases can be shown:

| Request | Status | Priority | Deadline when seeded |
|---|---|---|---|
| SR-…-000001 No power | New | urgent | due in 1 hour (not overdue) |
| SR-…-000002 Water leak | Triaged | normal | due exactly now (not overdue yet; becomes overdue a moment later) |
| SR-…-000003 Network down | Assigned to Kamal | low | 2 hours late (overdue) |
| SR-…-000004 AC not cooling | Closed | normal | past due, but Closed is never overdue |

Each seeded request also has the history rows for the steps it has gone through.

## Migrations

The project has no migration tool. The whole database is described in one file,
[`server/db/schema.sql`](server/db/schema.sql), which drops and re-creates every table, so
`npm run db:reset` always gives a clean, known state. This is fine for a coursework app with
demo data only. A production system would use versioned migrations instead (see
[docs/design-notes.md](docs/design-notes.md)).

## Tests

```bash
cd server
npm run db:start   # in its own window, if it is not running
npm test
```

The tests use a separate database, `servicedesk_test` (created by `db:start`), so your demo
data is not touched. Each test starts from fresh seed data with the clock fixed at
`2026-06-01T08:00:00Z`. Last run: **51 tests, 51 passed**. See
[docs/testing.md](docs/testing.md) for what each test proves.

## Demo clock

When `DEMO_CLOCK=true`, a yellow bar under the menu shows the server time. The coordinator can
move it forward (+1 hour, +1 day) to show requests becoming overdue without waiting, then go
back to real time. With `DEMO_CLOCK` unset or `false`, the route does not exist (404) and the bar
is hidden.

## Project layout

```
client/src/
  App.jsx             menu and screens (hash routes such as #/requests/3)
  api.js              fetch wrapper: adds the token, turns errors into ApiError
  pages/              Login, Queue, RequestDetail, NewRequest, Customers, CustomerDetail, DemoClock
server/
  db/schema.sql       tables, keys and checks
  db/seed.js          demo data (npm run db:reset)
  db/start.js         embedded PostgreSQL on port 5433 (npm run db:start)
  src/app.js          Express app and routes
  src/auth.js         login check (JWT) and role check
  src/rules.js        SLA hours, overdue rule, allowed status moves
  src/clock.js        current time (can be fixed for tests and the demo)
  src/errors.js       one error format for every reply
  src/routes/         auth, customers, technicians, requests, demo
  test/               automated tests
docs/                 documents listed above
```
