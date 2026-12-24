# API reference

Base URL: `http://localhost:4000`. Bodies are JSON. Every route except `POST /auth/login` needs
the header `Authorization: Bearer <token>`. Who may call each route is in
[permissions.md](permissions.md).

Responses use the database column names (snake_case). Request bodies use camelCase.

## Errors

Every error has the same shape:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Invalid input",
  "details": [{ "field": "title", "message": "Too small: expected string to have >=1 characters" }] } }
```

| Status | Codes | When |
|---|---|---|
| 400 | `VALIDATION_ERROR`, `BAD_JSON` | missing or wrong fields, broken JSON |
| 401 | `UNAUTHENTICATED`, `BAD_CREDENTIALS` | no, bad or expired token; wrong login |
| 403 | `FORBIDDEN` | the role may not do this |
| 404 | `NOT_FOUND` | no such record, or a technician asking for someone else's request |
| 409 | `VERSION_CONFLICT`, `IDEMPOTENCY_CONFLICT`, `POSSIBLE_DUPLICATE` | stale version, reused `clientRequestId`, customer may already exist |
| 422 | `INVALID_TRANSITION`, `INVALID_STATE`, `INVALID_LOCATION`, `CUSTOMER_UNAVAILABLE`, `TECHNICIAN_NOT_ELIGIBLE`, `ASSIGNEE_REQUIRED`, `SAME_ASSIGNEE`, `NOTES_REQUIRED` | the input is well formed but breaks a business rule |
| 500 | `SERVER_ERROR` | unexpected error (details only in the server log) |

---

## Auth

### POST /auth/login

```http
POST /auth/login
{ "username": "intake", "password": "Demo@1234" }
```

`200`

```json
{ "token": "eyJhbGciOi...", "user": { "id": 1, "name": "Ishara", "role": "intake" } }
```

The token is valid for 8 hours. A wrong username or password gives `401 BAD_CREDENTIALS`.

## Technicians

### GET /technicians

`200`: active technicians with their skills, used to choose an assignee.

```json
[ { "id": 3, "name": "Kamal", "skills": ["electrical", "network"] },
  { "id": 4, "name": "Nimal", "skills": ["plumbing", "hvac"] },
  { "id": 5, "name": "Saman", "skills": ["network", "plumbing"] } ]
```

## Customers

### POST /customers

Phones are cleaned (`077-555 0101` becomes `+94775550101`) and emails are lower-cased.

```http
POST /customers
{ "name": "Matara Mart", "phone": "077-555 0101", "email": "shop@matara.example" }
```

`201`

```json
{ "id": 4, "reference": "CUS-00004", "name": "Matara Mart", "phone": "+94775550101",
  "email": "shop@matara.example", "status": "active", "created_at": "2026-12-24T05:00:00.000Z" }
```

If a customer with the same phone **or** email exists, nothing is saved:

`409`

```json
{ "error": { "code": "POSSIBLE_DUPLICATE",
  "message": "A customer with this email or phone already exists",
  "details": { "duplicates": [ { "id": 1, "reference": "CUS-00001", "name": "Lotus Traders",
    "phone": "+94770000001", "email": "accounts@lotus.example" } ] } } }
```

Send the same body again with `"confirmDuplicate": true` to save it anyway.

### GET /customers?search=

Searches name, reference, phone and email (contains, case ignored). Returns an array of
customers sorted by name, including inactive ones.

### GET /customers/:id

`200`: the customer with `locations`, each with its `contacts`.

```json
{ "id": 1, "reference": "CUS-00001", "name": "Lotus Traders", "status": "active", "...": "...",
  "locations": [ { "id": 1, "customer_id": 1, "label": "Head office",
    "address": "1 Sample Road, Sri Lanka",
    "contacts": [ { "id": 1, "location_id": 1, "name": "Head office contact",
      "phone": "+94770000001", "email": null } ] } ] }
```

### POST /customers/:id/locations

```http
POST /customers/2/locations
{ "label": "Branch", "address": "5 Hill Street, Kandy",
  "contact": { "name": "Ruwan", "phone": "0711234567", "email": "ruwan@clinic.example" } }
```

`201`: the location with its `contacts`. The location and contact are saved in one
transaction. An inactive customer gives `422 CUSTOMER_UNAVAILABLE`.

### DELETE /customers/:id

Makes the customer **inactive** (the row and its history stay). `200` with the customer.
New requests for an inactive customer give `422 CUSTOMER_UNAVAILABLE`.

## Requests

### POST /requests

```http
POST /requests
{ "clientRequestId": "6f1c2a9e-4b7d-4c1e-9a55-0d3b8f2e7c11",
  "customerId": 1, "locationId": 1, "category": "electrical", "priority": "urgent",
  "title": "Lights off", "description": "Office lights are off on the second floor" }
```

| Field | Rule |
|---|---|
| `clientRequestId` | 1–100 characters, made once per form by the client |
| `category` | `electrical`, `plumbing`, `hvac` or `network` |
| `priority` | `urgent`, `normal` or `low` |
| `title` / `description` | 1–200 / 1–5000 characters |

`201` (new):

```json
{ "id": 5, "reference": "SR-2026-000005", "client_request_id": "6f1c2a9e-...",
  "customer_id": 1, "location_id": 1, "assignee_id": null, "category": "electrical",
  "title": "Lights off", "description": "Office lights are off on the second floor",
  "priority": "urgent", "status": "New", "resolution_notes": null,
  "created_at": "2026-12-24T05:00:00.000Z", "due_at": "2026-12-24T09:00:00.000Z",
  "resolved_at": null, "closed_at": null, "version": 1, "is_overdue": false }
```

- Same `clientRequestId` and same details again: `200` with the **same** request.
- Same `clientRequestId`, different details: `409 IDEMPOTENCY_CONFLICT`.
- Location of another customer: `422 INVALID_LOCATION`. Inactive customer: `422 CUSTOMER_UNAVAILABLE`.

### GET /requests

| Query | Meaning |
|---|---|
| `search` | contains, in reference, title or customer name |
| `status` | `New`, `Triaged`, `Assigned`, `Resolved` or `Closed` |
| `priority` | `urgent`, `normal` or `low` |
| `overdue` | `true` = only overdue, `false` = only not overdue |
| `page` | from 1 (default 1) |
| `pageSize` | 1–100 (default 20) |

Sorted with open requests first, then by `due_at` (soonest deadline first). Technicians get
only their own requests.

```http
GET /requests?overdue=true&page=1&pageSize=20
```

`200`

```json
{ "items": [ { "id": 3, "reference": "SR-2026-000003", "title": "Network down",
    "status": "Assigned", "priority": "low", "due_at": "2026-12-24T03:00:00.000Z",
    "customer_name": "Kandy Clinic", "location_label": "Main store",
    "location_address": "3 Sample Road, Sri Lanka", "assignee_name": "Kamal", "is_overdue": true, "...": "..." } ],
  "page": 1, "pageSize": 20, "total": 1,
  "statusCounts": { "New": 0, "Triaged": 0, "Assigned": 1, "Resolved": 0, "Closed": 0 } }
```

`statusCounts` gives the number of requests in each status that match **all** the current
filters, including `status` and the technician's own-only rule, but not paging. The counts always
add up to `total`. All five statuses are always present.

### GET /requests/:id

`200`: the request plus `customer_name`, `customer_reference`, `customer_phone`,
`location_label`, `location_address`, `assignee_name` and `history` (oldest first).
Assign and reassign history rows also have `from_assignee_name` and `to_assignee_name`.

```json
{ "id": 3, "reference": "SR-2026-000003", "status": "Assigned", "version": 1, "is_overdue": true,
  "customer_name": "Kandy Clinic", "location_label": "Main store", "assignee_name": "Kamal",
  "history": [
    { "type": "created", "from_status": null, "to_status": "New", "actor_name": "Ishara",
      "actor_role": "intake", "note": null, "details": null, "created_at": "..." },
    { "type": "status_changed", "from_status": "New", "to_status": "Triaged", "...": "..." },
    { "type": "status_changed", "from_status": "Triaged", "to_status": "Assigned",
      "details": { "from": null, "to": 3 }, "...": "..." } ] }
```

### PATCH /requests/:id (correct details)

Only while New or Triaged. Send `version` and any of `title`, `description`, `category`,
`priority`, `locationId` (the location must belong to the same customer).

```http
PATCH /requests/1
{ "version": 1, "title": "No power in kitchen", "priority": "low" }
```

`200`: the updated request with `version: 2`. A new priority recalculates `due_at` from
`created_at`. The history row (`type: "updated"`) lists each change:
`{ "title": { "from": "No power", "to": "No power in kitchen" }, "priority": { "from": "urgent", "to": "low" } }`.
A location change is stored as ids (`"locationId": { "from": 1, "to": 2 }`), and
`GET /requests/:id` adds `from_location_label` and `to_location_label` to that history row.

Stale version:

`409`

```json
{ "error": { "code": "VERSION_CONFLICT",
  "message": "Someone else changed this request. Reload it and try again",
  "details": { "currentVersion": 2 } } }
```

### PATCH /requests/:id/status

| Body | Who |
|---|---|
| `{ "version": 1, "status": "Triaged" }` | intake |
| `{ "version": 2, "status": "Assigned", "assigneeId": 3 }` | coordinator (Triaged → Assigned) |
| `{ "version": 3, "status": "Assigned", "assigneeId": 5 }` | coordinator, on an **Assigned** request: **reassign** to another eligible technician |
| `{ "version": 3, "status": "Resolved", "notes": "Replaced the fuse" }` | the assigned technician |
| `{ "version": 4, "status": "Closed" }` | coordinator |

`200`: the updated request with `version` one higher.

**Reassign.** Sending `status: "Assigned"` for a request that is already Assigned changes the
technician. The same checks apply: `version`, an active technician with the category skill, and
it must be a different technician (`422 SAME_ASSIGNEE`). The status stays Assigned. The history row
has `type: "reassigned"` and `details: { "from": 3, "to": 5 }`, and `GET /requests/:id` adds
`from_assignee_name` and `to_assignee_name` to it. After that only the new technician can see the
request, add notes and resolve it.

Failures:

```json
{ "error": { "code": "INVALID_TRANSITION", "message": "A Closed request cannot move to Triaged" } }
{ "error": { "code": "TECHNICIAN_NOT_ELIGIBLE", "message": "This technician is not active or has no plumbing skill" } }
{ "error": { "code": "SAME_ASSIGNEE", "message": "This technician already has the request" } }
{ "error": { "code": "NOTES_REQUIRED", "message": "Resolution notes are required" } }
{ "error": { "code": "FORBIDDEN", "message": "Only coordinator can move a request to Closed" } }
```

### POST /requests/:id/progress

Assigned technician only, while the request is Assigned.

```http
POST /requests/3/progress
{ "note": "Waiting for a new router" }
```

`201`: the new history row (`type: "progress_note"`). Not Assigned: `422 INVALID_STATE`.

## Demo clock (only when `DEMO_CLOCK=true`)

### GET /demo/clock

`200` → `{ "now": "2026-12-24T05:00:00.000Z", "fixed": false }`

### PUT /demo/clock (coordinator)

```http
PUT /demo/clock
{ "now": "2026-12-25T05:00:00Z" }
```

`200` → `{ "now": "2026-12-25T05:00:00.000Z", "fixed": true }`. Send `{ "now": null }` to go back
to real time. The time is kept in memory only and resets when the server restarts.
