# ER diagram

The diagram below is in Mermaid and renders on GitHub. The source of truth is
[`server/db/schema.sql`](../server/db/schema.sql).

```mermaid
erDiagram
    USERS ||--o{ REQUESTS : "assigned to (technician)"
    USERS ||--o{ REQUEST_EVENTS : "acts in"
    CUSTOMERS ||--o{ SERVICE_LOCATIONS : has
    SERVICE_LOCATIONS ||--o{ CONTACTS : has
    CUSTOMERS ||--o{ REQUESTS : raises
    SERVICE_LOCATIONS ||--o{ REQUESTS : "work done at"
    REQUESTS ||--o{ REQUEST_EVENTS : "history of"

    USERS {
        int id PK
        text username UK
        text name
        text password_hash
        text role "intake | coordinator | technician"
        text_array skills "electrical, plumbing, hvac, network"
        boolean active
    }
    CUSTOMERS {
        int id PK
        text reference UK "CUS-00001"
        text name
        text phone "indexed, +94..."
        text email "indexed, lower case"
        text status "active | inactive"
        timestamptz created_at
    }
    SERVICE_LOCATIONS {
        int id PK
        int customer_id FK
        text label
        text address
    }
    CONTACTS {
        int id PK
        int location_id FK
        text name
        text phone
        text email "optional"
    }
    REQUESTS {
        int id PK
        text reference UK "SR-2026-000001"
        text client_request_id UK "for safe retries"
        text payload_hash "fingerprint of the details"
        int customer_id FK
        int location_id FK "with customer_id"
        int assignee_id FK "nullable"
        text category
        text title
        text description
        text priority "urgent | normal | low"
        text status "New ... Closed"
        text resolution_notes
        timestamptz created_at
        timestamptz due_at
        timestamptz resolved_at
        timestamptz closed_at
        int version "optimistic locking"
    }
    REQUEST_EVENTS {
        int id PK
        int request_id FK
        int actor_id FK
        text type "created | updated | status_changed | reassigned | progress_note"
        text from_status
        text to_status
        text note
        jsonb details
        timestamptz created_at
    }
```

## Notes on the design

- **Location must belong to the customer.** `requests (location_id, customer_id)` is a composite
  foreign key to `service_locations (id, customer_id)`. The database itself refuses a request
  whose location belongs to another customer, even if the API check were skipped.
- **No resolving without notes.** A `CHECK` on `requests` refuses status `Resolved` or `Closed`
  when `resolution_notes` is empty. A test proves this with a direct SQL update.
- **Allowed values** for role, status, priority, category and customer status are `CHECK` lists.
- **History is append-only.** The app only ever inserts into `request_events`; it never updates
  or deletes. Each history row is written in the same transaction as the change it describes.
- **Customers are never deleted.** "Delete" sets `status = 'inactive'`, so old requests keep
  their customer.
- **References** come from two sequences: `CUS-00001` and `SR-<year>-000001`.
- **Indexes:** `customers(email)` and `customers(phone)` for the duplicate check, and
  `requests(status, priority, due_at)` for the queue.
- **`version`** starts at 1 and goes up by one on every change to the request (see the API's
  409 `VERSION_CONFLICT`).
