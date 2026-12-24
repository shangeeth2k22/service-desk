# Test evidence

## How the tests run

- **Tools:** Node's built-in test runner (`node:test`) and `supertest`, which calls the Express
  app directly without opening a port.
- **Database:** a separate PostgreSQL database, `servicedesk_test`. Before each test the schema
  is re-created and the seed data added, so every test starts from the same known state.
- **Time:** the app clock is fixed at `2026-06-01T08:00:00Z` (see
  [server/test/helpers.js](../server/test/helpers.js)), so the SLA edges are exact.
- **Command:** `cd server && npm test` (the database must be running: `npm run db:start`).
- **IDs:** every automated test name starts with its ID (`T01` … `T53`), so each row below can
  be found in [test-output.txt](test-output.txt). `M01` … `M12` are manual checks in the browser.

## Result

Last run on Windows 11, Node 24.20.0, PostgreSQL 16.16: **53 automated tests, 53 passed,
0 failed**, plus 12 manual browser checks, all passed. Full output: [test-output.txt](test-output.txt).

## Standard preconditions

Unless a row says otherwise, every automated test starts from **S** = fresh seed data, clock
fixed at `2026-06-01T08:00Z`, users logged in:

| Seed request | Customer / location | Category, priority | Status | Due |
|---|---|---|---|---|
| 1 "No power" | Lotus Traders / Head office | electrical, urgent | New | in 1 hour |
| 2 "Water leak" | Lotus Traders / Warehouse | plumbing, normal | Triaged | exactly now |
| 3 "Network down" | Kandy Clinic / Main store | network, low | Assigned to Kamal | 2 hours ago |
| 4 "AC not cooling" | Galle Bay Hotel / Front building | hvac, normal | Closed (Nimal) | 10 hours ago |

Users: intake (Ishara), coord (Chamod), tech1 Kamal (electrical, network), tech2 Nimal
(plumbing, hvac), tech3 Saman (network, plumbing). Customer 1 has locations 1 and 2, customer 2
has location 3, customer 3 has location 4.

## Test evidence table

### Automated: SLA and overdue rules (`rules.test.js`)

| ID | Preconditions | Action | Expected | Actual | Result |
|---|---|---|---|---|---|
| T01 | created 08:00 | `dueAt()` for urgent, normal, low | +4 h, +24 h, +72 h | +4 h, +24 h, +72 h | Pass |
| T02 | New, urgent, due 12:00 | `isOverdue()` at 11:59:59.999 | false | false | Pass |
| T03 | Assigned, due 12:00 | `isOverdue()` at exactly 12:00:00.000 | false | false | Pass |
| T04 | Triaged, due 12:00 | `isOverdue()` at 12:00:00.001 | true | true | Pass |
| T05 | Resolved / Closed, due long ago | `isOverdue()` 1000 h later | false for both | false for both | Pass |

### Automated: login, roles, customers (`auth-customers.test.js`)

| ID | Preconditions | Action | Expected | Actual | Result |
|---|---|---|---|---|---|
| T06 | S | `POST /auth/login` coord / Demo@1234 | 200, token, role coordinator | 200, token, coordinator | Pass |
| T07 | S | login with a wrong password | 401 BAD_CREDENTIALS | 401 BAD_CREDENTIALS | Pass |
| T08 | S | `GET /requests` with no token, then a bad token | 401 both | 401 both | Pass |
| T09 | S, tech1 | `GET /customers` | 403 FORBIDDEN | 403 FORBIDDEN | Pass |
| T10 | S | login with broken JSON `{bad` | 400 BAD_JSON in the error shape | 400 BAD_JSON | Pass |
| T11 | S, coord | `GET /technicians` | Kamal, Nimal, Saman with skills | Kamal, Nimal, Saman | Pass |
| T12 | S, intake | create customer, phone `077-555 0101`, upper-case email | 201, `CUS-00004`, `+94775550101`, lower-case email | 201, CUS-00004, +94775550101, shop@matara.example | Pass |
| T13 | S, intake | create with empty name, bad phone and bad email | 400, details for name, phone, email | 400, 3 field details | Pass |
| T14 | S, intake | create with Lotus's phone; then again with `confirmDuplicate` | 409 POSSIBLE_DUPLICATE listing Lotus; then 201 | 409 listing Lotus Traders; 201 | Pass |
| T15 | S, coord | `GET /customers?search=clinic` | only Kandy Clinic | Kandy Clinic | Pass |
| T16 | S, intake | `GET /customers/1`, `/999`, `/abc` | 200 with 2 locations and contacts; 404; 404 | 200 (2 locations, 1 contact each); 404; 404 | Pass |
| T17 | S, intake | add location with contact phone `0711234567` to customer 2 | 201, contact `+94711234567` | 201, +94711234567 | Pass |
| T18 | S, intake | `DELETE /customers/3`, then create a request and a location for them | 200 inactive; 422 CUSTOMER_UNAVAILABLE; 422 | 200 inactive; 422; 422 | Pass |

### Automated: service requests (`requests.test.js`)

| ID | Preconditions | Action | Expected | Actual | Result |
|---|---|---|---|---|---|
| T19 | S, intake | create an urgent request | 201, `SR-2026-…`, New, version 1, due +4 h, 1 history row, no `payload_hash` | as expected | Pass |
| T20 | S, intake | send the same body twice | 201 then 200, same id, one row | 201, 200, same id, 1 row | Pass |
| T21 | S, intake | same `clientRequestId`, priority changed | 409 IDEMPOTENCY_CONFLICT | 409 IDEMPOTENCY_CONFLICT | Pass |
| T22 | S, intake | send the same body twice at the same moment | one 201 and one 200, same id | 200 + 201, same id | Pass |
| T23 | S, intake | category `gardening`, empty title | 400 with category and title | 400, category + title | Pass |
| T24 | S, intake | customer 1 with location 3 (customer 2's) | 422 INVALID_LOCATION; requests and history rows unchanged | 422 INVALID_LOCATION; requests and history rows unchanged | Pass |
| T25 | S, coord | `POST /requests` | 403; requests and history rows unchanged | 403; requests and history rows unchanged | Pass |
| T26 | S, coord | `GET /requests` | overdue only for request 3 (request 2 is exactly due) | 1 false, 2 false, 3 true, 4 false | Pass |
| T27 | S, coord | `?overdue=true`; clock +1 ms; `?overdue=true`; `?overdue=false` | [3]; then [2, 3]; then [1, 4] | [3]; [2, 3]; [1, 4] | Pass |
| T28 | S, coord | filter status=Triaged; priority=urgent; search=kandy; search by reference | Water leak; No power; Network down with location Main store; 1 result | as expected | Pass |
| T29 | S, coord | pages 1 and 2 with pageSize 3; pageSize 1000 | total 4; [3, 2, 1] then [4]; 400 | total 4; Network down, Water leak, No power; AC not cooling; 400 | Pass |
| T30 | S | `statusCounts` with no filter, overdue, search, priority, status, and as tech1 | counts per status match the filters and add up to `total` | e.g. no filter {New 1, Triaged 1, Assigned 1, Resolved 0, Closed 1}; tech1 {Assigned 1} | Pass |
| T31 | S | `GET /requests` as tech1 and as tech2 | Kamal: Network down only; Nimal: AC not cooling only | as expected | Pass |
| T32 | S, coord | `GET /requests/4` | customer, location, history New → … → Closed | Galle Bay Hotel, address, 5 history rows in order | Pass |
| T33 | S | tech1 `GET /requests/3` and `/4`; coord `/999` | 200; 404; 404 | 200; 404; 404 | Pass |
| T34 | S, intake | `PATCH /requests/1` version 1, new title, priority low | 200, version 2, due = created + 72 h, history `updated` with from/to | as expected | Pass |
| T35 | S, intake | `PATCH /requests/2` with version 7 | 409 VERSION_CONFLICT, currentVersion 1, no history row | 409, currentVersion 1, history still 2 rows | Pass |
| T36 | S | intake corrects Assigned request 3; coord corrects request 1 | 422 INVALID_STATE; 403 | 422; 403 | Pass |
| T37 | S | create, then Triaged (intake), Assigned to Kamal (coord), Resolved with notes (tech1), Closed (coord) | 200 each, version 5, resolved_at and closed_at set, 5 history rows | as expected | Pass |
| T38 | S | coord → Triaged, intake → Assigned, coord → Resolved, tech1 → Closed | 403 each; requests and history rows unchanged | 403 each; requests and history rows unchanged | Pass |
| T39 | S, tech2 | resolve request 3 (Kamal's) | 404; requests and history rows unchanged | 404; requests and history rows unchanged | Pass |
| T40 | S | coord: New → Assigned; intake: Closed → Triaged; status `New` | 422 INVALID_TRANSITION; 422; 400; requests and history rows unchanged | 422; 422; 400; requests and history rows unchanged | Pass |
| T41 | S, coord | assign plumbing request 2 to Kamal; to inactive Nimal; to a coordinator; with no technician | 422 TECHNICIAN_NOT_ELIGIBLE; 422; 422; 422 ASSIGNEE_REQUIRED; no history row | as expected, history still 2 rows | Pass |
| T42 | S, tech1 | resolve request 3 with missing, empty and blank notes | 422 NOTES_REQUIRED each; requests and history rows unchanged | 422 each; requests and history rows unchanged | Pass |
| T43 | S | SQL `UPDATE requests SET status = 'Resolved'` on request 3 | database refuses (check constraint) | rejected by the check constraint | Pass |
| T44 | S, tech1 | resolve overdue request 3 with notes | `is_overdue` false | false | Pass |
| T45 | S, intake | triage and correct request 1 at the same time, both with version 1 | one 200, one 409; only one new history row | 200 + 409, history 2 rows | Pass |
| T46 | S, coord | reassign request 3 from Kamal to Saman (version 1) | 200, still Assigned, assignee 5, version 2; history `reassigned` {from 3, to 5} with both names | as expected | Pass |
| T47 | T46 done | tech1 views and resolves request 3; tech3 resolves it | 404; 404; 200 | 404; 404; 200 | Pass |
| T48 | S, coord | reassign to Kamal (same); to Nimal (no network); to Saman after making him inactive | 422 SAME_ASSIGNEE; 422 TECHNICIAN_NOT_ELIGIBLE; 422; no history row | as expected, history still 3 rows | Pass |
| T49 | S | reassign with version 9 (coord); as intake; Closed request 4 → Assigned | 409; 403; 422 INVALID_TRANSITION | 409; 403; 422 | Pass |
| T50 | S, tech1 | `POST /requests/3/progress` "Waiting for a part" | 201; last history note is that text | 201, note saved | Pass |
| T51 | S | progress note by tech2; by coord; blank note by tech1; on Closed request 4 by tech2 | 404; 403; 400; 422 | 404; 403; 400; 422 | Pass |
| T53 | S, intake | `PATCH /requests/1` version 1, locationId 2 | 200, location 2; history keeps ids {from 1, to 2} and adds names Head office → Warehouse | as expected | Pass |
| T52 | S, `DEMO_CLOCK=true` | intake `PUT /demo/clock`; coord sets +2 h; tech1 reads the clock | 403; 200 and 3 overdue requests; fixed true | 403; 200, 3 overdue; fixed true | Pass |

### Manual: web app in Microsoft Edge

Run against the real server (`DEMO_CLOCK=true`) and the Vite dev server with fresh seed data,
using an automated browser script (not part of the repository). The "Actual" column is what the
screen showed.

| ID | Preconditions | Action | Expected | Actual | Result |
|---|---|---|---|---|---|
| M01 | login screen | log in as intake with a wrong password | error message, still on the login screen | "Wrong username or password" | Pass |
| M02 | intake logged in | add a customer with an existing phone (077 000 0001), then change the phone and save | duplicate warning listing the match; then saved | warning listing Lotus Traders; CUS-00004 saved | Pass |
| M03 | M02 done | add location "Main shop" with contact Sunil | location and contact listed | "Contact: Sunil" shown | Pass |
| M04 | M03 done | new urgent electrical request for Colombo Bakery; then Mark as Triaged | request page opens; history shows created and triaged | SR-2026-000005; both rows shown | Pass |
| M05 | coord logged in, M04 done | open the request and assign | only electrical technicians offered | only "Kamal (electrical, network)"; assigned | Pass |
| M06 | tech1 logged in, M05 done | add a progress note; resolve with empty notes; resolve with notes | note in history; error; Resolved | note shown; "Resolution notes are required"; Resolved | Pass |
| M07 | coord, M06 done | Close request | Closed; history shows every step with who and when | Closed, 6 history rows | Pass |
| M08 | coord, queue | demo clock +1 day | open requests show the Overdue badge | 3 Overdue badges | Pass |
| M09 | coord, fresh seed | open request 3 (Kamal, network) and reassign | only other network technicians offered; history shows the change | only "Saman (network, plumbing)"; "reassigned from Kamal to Saman" | Pass |
| M10 | coord, fresh seed | open the queue, then request 4 (Closed) | status counts and Location column on the queue; resolved time and resolution time on the request page | New 1, Triaged 1, Assigned 1, Resolved 0, Closed 1, total 4; locations shown; "resolution time 2 h 0 min, within SLA" and the closed time | Pass |
| M11 | intake, fresh seed | open request 1, choose location Warehouse in Correct details, save | only this customer's locations offered; history shows names, not ids | Head office and Warehouse offered; "corrected location from "Head office" to "Warehouse"" | Pass |
| M12 | tech1 (Kamal) logged in, fresh seed | look at the menu, then open request 3 (Assigned to Kamal) | no Customers menu; no Assign or Close button | menu shows only Requests (no New request or Customers); only "Network down" listed; its page has no Assign or Close button, only Add progress note and Resolve with notes | Pass |

## Requirement-to-test mapping

| Requirement | Test IDs |
|---|---|
| Login with JWT; wrong login refused | T06, T07, M01 |
| Every route needs login | T08 |
| Role permissions | T09, T25, T36, T38, T49, T51, T52, M12 |
| Technician sees and changes only their own requests | T31, T33, T39, T47, T51 |
| One error format; input validation | T10, T13, T23, T40 |
| Customer create with reference and clean data | T12, M02 |
| Duplicate customer warning and confirm | T14, M02 |
| Customer search and details with locations and contacts | T15, T16 |
| Add a service location with a contact | T17, M03 |
| Make a customer inactive (no delete); no new work for them | T18 |
| Technician list with skills | T11 |
| Create request: reference, New status, due time | T19, M04 |
| Location must belong to the customer | T24 |
| Repeated `clientRequestId`, same details → 200 with the same request | T20, T22 |
| Repeated `clientRequestId`, different details → 409 | T21 |
| SLA: urgent 4 h, normal 24 h, low 72 h | T01, T19, T34 |
| Overdue: exactly at due time is not overdue | T02, T03, T04, T26, T27 |
| Resolved and Closed are never overdue | T05, T26, T44 |
| Queue filters: search, status, priority, overdue, paging | T27, T28, T29 |
| Queue status counts match the current filters | T30, M10 |
| Queue shows the location | T28, M10 |
| View a request with history | T32, M07 |
| Correct a request (New or Triaged only); new priority gives a new due time | T34, T36 |
| Correct the location (same customer only); history shows location names | T24, T53, M11 |
| Lifecycle New → Triaged → Assigned → Resolved → Closed | T37, M04, M05, M06, M07 |
| No skipping, no reopening | T40, T49 |
| Eligible technician = active and has the category skill | T41, T48, M05, M09 |
| Reassign an Assigned request to another eligible technician | T46, T47, T48, T49, M09 |
| Resolving needs notes (API and database) | T42, T43, M06 |
| Resolution time shown on the request page | M10 |
| Version check: old version → 409 | T35, T45, T49 |
| History row in the same transaction as each change (none when a change fails) | T19, T24, T25, T34, T35, T37, T38, T39, T40, T41, T42, T45, T46, T48 |
| Progress notes by the assigned technician | T50, T51, M06 |
| Demo clock to show overdue | T27, T52, M08 |
