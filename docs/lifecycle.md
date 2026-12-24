# Request lifecycle rules

```mermaid
stateDiagram-v2
    [*] --> New: intake creates
    New --> Triaged: intake
    Triaged --> Assigned: coordinator picks an eligible technician
    Assigned --> Assigned: coordinator reassigns to another eligible technician
    Assigned --> Resolved: assigned technician, notes required
    Resolved --> Closed: coordinator
    Closed --> [*]
```

## Moves

| From | To | Who | Extra rule | Saved on the request |
|---|---|---|---|---|
| (none) | New | Intake | customer must be active; location must belong to the customer | `created_at`, `due_at` |
| New | Triaged | Intake | – | – |
| Triaged | Assigned | Coordinator | `assigneeId` required; technician must be **active** and have the request's **category skill** | `assignee_id` |
| Assigned | Assigned (reassign) | Coordinator | `assigneeId` required; a **different**, active technician with the **category skill** | `assignee_id` (history type `reassigned`) |
| Assigned | Resolved | The assigned technician | `notes` required (not blank) | `resolution_notes`, `resolved_at` |
| Resolved | Closed | Coordinator | – | `closed_at` |

- **Reassigning** keeps the status Assigned and moves the job to the new technician. The old
  technician can no longer see it; the history row shows both names. Choosing the same technician
  gives **422 SAME_ASSIGNEE**.
- **One step at a time.** Any other move (skipping, going back, or reopening a Closed request)
  is refused with **422 INVALID_TRANSITION**.
- **Corrections** (`PATCH /requests/:id`) are allowed only while **New** or **Triaged**, by
  intake. Otherwise **422 INVALID_STATE**.
- **Progress notes** can be added only while **Assigned**, by the assigned technician. They go
  into the history and do not change the status or the version.

## SLA and overdue

| Priority | Time allowed from creation |
|---|---|
| urgent | 4 hours |
| normal | 24 hours |
| low | 72 hours |

- `due_at = created_at + hours for the priority`. If intake corrects the priority, `due_at` is
  worked out again, still from the original `created_at`.
- A request is **overdue** when `now > due_at` (strictly later). **Exactly at the due time it is
  not overdue.**
- **Resolved and Closed requests are never overdue**, even if they were finished late.
- The same rule is used in two places, and tests check that they agree: `isOverdue()` in
  [server/src/rules.js](../server/src/rules.js) for the `is_overdue` flag, and the SQL behind
  `GET /requests?overdue=true`.
- "Now" comes from [server/src/clock.js](../server/src/clock.js), so tests and the demo can fix
  the time.

## Safe changes

- **Version check.** Every change sends the `version` the user last saw. If the request has
  changed since then, the reply is **409 VERSION_CONFLICT** and nothing is saved; the web app
  offers "Reload the latest version". The row is locked (`SELECT … FOR UPDATE`) while it is
  checked and changed, so two changes at the same moment cannot both win.
- **History in the same transaction.** The change and its `request_events` row are saved
  together, or neither is.
- **Repeated create.** `POST /requests` carries a `clientRequestId` made by the browser once per
  form. Sending it again with the same details returns the existing request (**200**) instead of
  making a second one. With different details the reply is **409 IDEMPOTENCY_CONFLICT**.
