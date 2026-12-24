# Test evidence

## How the tests run

- **Tools:** Node's built-in test runner (`node:test`) and `supertest`, which calls the Express
  app directly without opening a port.
- **Database:** a separate PostgreSQL database, `servicedesk_test`. Before each test the schema
  is re-created and the seed data added, so every test starts from the same known state.
- **Time:** the app clock is fixed at `2026-06-01T08:00:00Z` (see
  [server/test/helpers.js](../server/test/helpers.js)), so the SLA edges are exact. For example,
  the seeded "Water leak" is due at exactly that instant.
- **Command:** `cd server && npm test` (the database must be running: `npm run db:start`).

## Result

Last run on Windows 11, Node 24.20.0, PostgreSQL 16.16: **52 tests, 52 passed, 0 failed**.
Full output: [test-output.txt](test-output.txt).

## Requirement mapping

Test names are exactly as they appear in the output. Files: `rules` = `rules.test.js`,
`auth-cust` = `auth-customers.test.js`, `req` = `requests.test.js`.

| Requirement | Tests that prove it |
|---|---|
| **Login with JWT**; bad login refused | auth-cust: "login: right password gives a token and the role", "login: wrong password is 401" |
| Every route needs login | auth-cust: "auth: no token or a bad token is 401" |
| **Role permissions** | auth-cust: "roles: technician cannot see customers (403)"; req: "create: only intake may create (403)", "correct: only New or Triaged (422), only intake (403)", "lifecycle: wrong role for a step is 403", "progress: others, empty notes and other statuses are refused", "demo clock: coordinator moves time; others cannot" |
| Technician sees **own requests only** | req: "queue: a technician sees only their own requests", "view: a technician gets 404 for someone else's request", "lifecycle: only the assigned technician can resolve" |
| One error format; input validation | auth-cust: "errors: bad JSON gives the standard error shape", "customers: invalid input is 400 with field details"; req: "create: missing or invalid fields are 400" |
| **Customers**: create with reference and clean data | auth-cust: "customers: create gives a reference and a clean phone" |
| Duplicate customer warning and confirm | auth-cust: "customers: same phone or email warns (409), confirm saves" |
| Customer search and details with locations/contacts | auth-cust: "customers: search by name, reference, phone or email", "customers: detail shows locations with contacts; unknown id is 404" |
| Add service location with contact | auth-cust: "customers: add a location with its contact" |
| Make customer inactive (no delete); no new work for them | auth-cust: "customers: make inactive keeps the row; no new requests for them" |
| Technician list with skills | auth-cust: "technicians: list with skills for logged-in users" |
| **Create request**: reference, New, due time | req: "create: 201 with reference, New status, due time from priority" |
| Location must belong to the customer | req: "create: location of another customer is 422" |
| **Repeated clientRequestId**: same → 200 same request | req: "create: same clientRequestId and same details returns the same request (200)", "create: two identical sends at the same time make one request" |
| Repeated clientRequestId: different details → 409 | req: "create: same clientRequestId with different details is 409" |
| **SLA** urgent 4 h / normal 24 h / low 72 h | rules: "SLA: urgent 4 h, normal 24 h, low 72 h from creation" |
| **Overdue**: exactly at due time is not overdue | rules: "overdue: before due is not overdue", "overdue: exactly at due time is not overdue", "overdue: one millisecond after due is overdue"; req: "queue: overdue flag uses the strict rule (exactly due is not overdue)" |
| Resolved and Closed are never overdue | rules: "overdue: Resolved and Closed are never overdue"; req: "lifecycle: resolved request is no longer overdue" |
| **Queue** filters: search, status, priority, overdue, paging | req: "queue: filters by status, priority and search", "queue: overdue filter matches the flag, and changes as time passes", "queue: paging with total; earliest deadline first, finished last" |
| Queue shows the **location** of each request | req: "queue: filters by status, priority and search" (checks `location_label`) |
| Queue **status counts** match the current filters | req: "queue: status counts match the current filters" |
| View request with history | req: "view: detail has customer, location and history in order" |
| **Correct** request (New/Triaged only), new priority → new due time | req: "correct: intake fixes a New request; new priority moves the due time", "correct: only New or Triaged (422), only intake (403)" |
| **Lifecycle** New → Triaged → Assigned → Resolved → Closed | req: "lifecycle: full path with the right role at each step" |
| **Reassign** to another eligible technician (version, eligibility, history) | req: "reassign: coordinator moves an Assigned request to another eligible technician", "reassign: the new technician gets the job, the old one loses it", "reassign: refused for the same, an ineligible or an inactive technician", "reassign: old version is 409, other roles 403, not after Resolved" |
| No skipping, no reopening | req: "lifecycle: skipping a step or reopening is 422" |
| Eligible technician = active + category skill | req: "lifecycle: technician must be active and have the category skill" |
| Resolving needs notes (API and database) | req: "lifecycle: resolving needs notes", "lifecycle: the database also refuses Resolved without notes" |
| **Version** check: old version → 409 | req: "correct: old version is 409 and changes nothing", "concurrency: two changes with the same version, only one wins" |
| **History row in the same transaction** as each change | req: history counts in "create: 201 …", "lifecycle: full path …" (5 rows) and "correct: intake fixes …"; no row is added when a change fails ("correct: old version is 409 and changes nothing", "lifecycle: technician must be active …", "concurrency: …") |
| Progress notes by the assigned technician | req: "progress: assigned technician adds a note to the history", "progress: others, empty notes and other statuses are refused" |
| Demo clock | req: "demo clock: coordinator moves time; others cannot" |

## Manual check of the web app

The main workflow was also run in Microsoft Edge against the real server, using an automated
browser script (not part of the repository):

1. Wrong password shows "Wrong username or password".
2. Intake adds a customer with an existing phone: the duplicate warning appears; after a new
   phone it is saved. A location with a contact is added.
3. Intake creates an urgent electrical request and marks it Triaged.
4. Coordinator opens it; the technician list offers only Kamal (electrical skill) and assigns him.
5. Kamal adds a progress note, tries to resolve without notes (refused with "Resolution notes are
   required"), then resolves with notes.
6. Coordinator closes it. The history shows 6 rows with who and when.
7. Coordinator moves the demo clock +1 day: the open requests show the red Overdue badge.

No unexpected browser errors appeared. The only failed calls were the intended refusals (401,
409, 422).
