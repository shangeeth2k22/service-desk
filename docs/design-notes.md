# Assumptions, limitations and technology choices

## Assumptions

1. **Users are set up in advance.** There is no sign-up or user admin screen. The four demo
   users come from the seed, and each user has one role.
2. **Technician skills** are the same four values as request categories: electrical, plumbing,
   hvac and network.
3. **Duplicate customers** are customers with the same phone or the same email (after cleaning).
   This is a warning, not a block: intake can confirm a different customer with the same details,
   for example two businesses sharing a phone.
4. **Phone numbers** are Sri Lankan style. A leading `0` becomes `+94`, and spaces, dashes and
   brackets are removed.
5. **"Delete customer"** means making the customer inactive, so the service history is kept.
   Inactive customers cannot get new requests or locations, but their old requests stay visible.
6. **A technician asking for another technician's request gets 404**, not 403, so they cannot
   learn which request numbers exist.
7. **Status moves** are the four forward steps plus **reassigning** an Assigned request to another
   eligible technician. There is no cancelling or reopening. Reassigning to the technician who
   already has the request is refused (422), because it would change nothing.
8. **Corrections** are limited to the request details (title, description, category, priority,
   location). The customer of a request cannot be changed; a wrong customer means a new request.
9. **A new priority gives a new deadline** counted from the original creation time, not from
   the moment of the correction.
10. **Progress notes** are history only. They do not change the request, so they do not need or
    change the `version`.
11. **Overdue is worked out when asked**, using the server clock, and is not stored. A
    request is overdue only when the current time is strictly after `due_at`.
12. **Queue order**: open requests first, soonest deadline first, so the most urgent work is at
    the top.
13. **The `clientRequestId` is made by the browser** (`crypto.randomUUID()`) once per new-request
    form. "Same details" means the same customer, location, category, priority, title and
    description after trimming spaces.

## Limitations

- **No migrations.** `schema.sql` drops and re-creates everything, which suits demo data only.
- **Login token** is kept in the browser's `localStorage` and lasts 8 hours. There is no logout
  on the server and no refresh token.
- **Demo clock** is kept in server memory: one shared time for everyone, lost when the server
  restarts. It is meant for the demonstration only and is switched off without `DEMO_CLOCK=true`.
- **No notifications** (email or SMS) when a request is assigned or becomes overdue.
- **Search** uses `ILIKE '%text%'`. This is fine for this amount of data, but would need a
  full-text index for a large one.
- **No user or skill management screens**; changes to users need SQL or a new seed.
- **The web app is not built for phones**, and accessibility was not formally tested.
- **No HTTPS or rate limiting**; for real use it would sit behind a proxy that provides them.
- **One timezone:** times are stored in UTC and shown in the browser's local time.

## Why these technologies

| Choice | Reason |
|---|---|
| **PostgreSQL** | Real transactions, so a change and its history row are saved together. Also row locking (`FOR UPDATE`) for the version check, and `CHECK` and composite foreign keys that enforce rules in the database itself. |
| **embedded-postgres** | Runs PostgreSQL 16 from `npm` with no installer or admin rights, so anyone can set the project up on Windows with two commands. |
| **Express 5** | Small and well known. Version 5 passes errors from `async` routes to the error handler by itself, which keeps the routes short. |
| **pg with plain SQL** (no ORM) | The rules (locking, composite keys, overdue filter) are easy to see and explain in SQL. |
| **zod** | One schema per route both checks the input and gives clear field-by-field error messages. |
| **JWT + bcrypt** | Stateless login that is simple to test; passwords are stored only as hashes. |
| **React + Vite** | Fast to develop. Vite starts in under a second and needs almost no setup. No router library: four hash routes were enough. |
| **node:test + supertest** | Built into Node, so there is no extra test framework. supertest calls the app without starting a server. |
