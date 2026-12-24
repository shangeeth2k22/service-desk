# Permission matrix

There are three roles. Each user has exactly one. The server checks every rule; the web app
only hides the buttons a role cannot use.

✔ = allowed, ✘ = refused with **403 FORBIDDEN**, "own" = only requests assigned to that technician
(other requests answer **404**, as if they did not exist).

| Action | API | Intake | Coordinator | Technician |
|---|---|:-:|:-:|:-:|
| Log in | `POST /auth/login` | ✔ | ✔ | ✔ |
| List technicians and skills | `GET /technicians` | ✔ | ✔ | ✔ |
| Create a customer (with duplicate warning) | `POST /customers` | ✔ | ✘ | ✘ |
| Search / list customers | `GET /customers` | ✔ | ✔ | ✘ |
| View a customer with locations and contacts | `GET /customers/:id` | ✔ | ✔ | ✘ |
| Add a service location and contact | `POST /customers/:id/locations` | ✔ | ✘ | ✘ |
| Make a customer inactive | `DELETE /customers/:id` | ✔ | ✘ | ✘ |
| Create a service request | `POST /requests` | ✔ | ✘ | ✘ |
| See the request queue | `GET /requests` | ✔ all | ✔ all | own |
| View a request with history | `GET /requests/:id` | ✔ all | ✔ all | own |
| Correct request details (New or Triaged only) | `PATCH /requests/:id` | ✔ | ✘ | ✘ |
| New → Triaged | `PATCH /requests/:id/status` | ✔ | ✘ | ✘ |
| Triaged → Assigned (choose technician) | `PATCH /requests/:id/status` | ✘ | ✔ | ✘ |
| Reassign an Assigned request to another technician | `PATCH /requests/:id/status` | ✘ | ✔ | ✘ |
| Assigned → Resolved (with notes) | `PATCH /requests/:id/status` | ✘ | ✘ | own |
| Resolved → Closed | `PATCH /requests/:id/status` | ✘ | ✔ | ✘ |
| Add a progress note (while Assigned) | `POST /requests/:id/progress` | ✘ | ✘ | own |
| Read the demo clock* | `GET /demo/clock` | ✔ | ✔ | ✔ |
| Move the demo clock* | `PUT /demo/clock` | ✘ | ✔ | ✘ |

\* only when the server runs with `DEMO_CLOCK=true`.

## How it is enforced

- `requireAuth` ([server/src/auth.js](../server/src/auth.js)) checks the JWT and that the user is
  still **active**. A missing, wrong or expired token, or an inactive user, gives
  **401 UNAUTHENTICATED**.
- `requireRole(...)` gives **403** when the role is not in the list.
- For status changes, the role is chosen by the target status (`STATUS_ROLE` in
  [server/src/routes/requests.js](../server/src/routes/requests.js)).
- Technician "own only" is done in SQL for the queue (`assignee_id = me`) and in `loadRequest` for
  one request, so a technician cannot see, note or resolve another technician's job.
- Tests: "roles: technician cannot see customers", "lifecycle: wrong role for a step is 403",
  "lifecycle: only the assigned technician can resolve", "queue: a technician sees only their own
  requests" and others in [testing.md](testing.md).
