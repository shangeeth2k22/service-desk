-- start clean every time
DROP TABLE IF EXISTS request_events, requests, contacts,
  service_locations, customers, users CASCADE;
DROP SEQUENCE IF EXISTS request_ref_seq, customer_ref_seq;

-- counters for CUS-00001 and SR-2026-000001
CREATE SEQUENCE customer_ref_seq;
CREATE SEQUENCE request_ref_seq;

CREATE TABLE users (
  id            SERIAL PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL
                CHECK (role IN ('intake','coordinator','technician')),
  skills        TEXT[] NOT NULL DEFAULT '{}',
  active        BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE customers (
  id         SERIAL PRIMARY KEY,
  reference  TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL,
  phone      TEXT NOT NULL,
  email      TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'active'
             CHECK (status IN ('active','inactive')),
  created_at TIMESTAMPTZ NOT NULL
);

-- makes searching for duplicates fast
CREATE INDEX customers_email_idx ON customers(email);
CREATE INDEX customers_phone_idx ON customers(phone);

-- one customer can have many addresses
CREATE TABLE service_locations (
  id          SERIAL PRIMARY KEY,
  customer_id INT NOT NULL REFERENCES customers(id),
  label       TEXT NOT NULL,
  address     TEXT NOT NULL,
  UNIQUE (id, customer_id)
);

-- the person to meet at an address
CREATE TABLE contacts (
  id          SERIAL PRIMARY KEY,
  location_id INT NOT NULL REFERENCES service_locations(id),
  name        TEXT NOT NULL,
  phone       TEXT NOT NULL,
  email       TEXT
);

-- the main table: one row for each job
CREATE TABLE requests (
  id                SERIAL PRIMARY KEY,
  reference         TEXT NOT NULL UNIQUE,
  client_request_id TEXT NOT NULL UNIQUE,
  payload_hash      TEXT NOT NULL,

  customer_id       INT NOT NULL REFERENCES customers(id),
  location_id       INT NOT NULL,
  assignee_id       INT REFERENCES users(id),

  category          TEXT NOT NULL
    CHECK (category IN ('electrical','plumbing','hvac','network')),
  title             TEXT NOT NULL,
  description       TEXT NOT NULL,
  priority          TEXT NOT NULL
    CHECK (priority IN ('urgent','normal','low')),
  status            TEXT NOT NULL DEFAULT 'New'
    CHECK (status IN ('New','Triaged','Assigned','Resolved','Closed')),

  resolution_notes  TEXT,
  created_at        TIMESTAMPTZ NOT NULL,
  due_at            TIMESTAMPTZ NOT NULL,
  resolved_at       TIMESTAMPTZ,
  closed_at         TIMESTAMPTZ,
  version           INT NOT NULL DEFAULT 1,

  -- rule 1: the location must belong to this customer
  FOREIGN KEY (location_id, customer_id)
    REFERENCES service_locations(id, customer_id),

  -- rule 2: no resolving or closing without notes
  CHECK (status NOT IN ('Resolved','Closed')
    OR length(trim(coalesce(resolution_notes, ''))) > 0)
);

-- makes the queue fast
CREATE INDEX requests_queue_idx ON requests(status, priority, due_at);

-- history: we only add rows here, never change them
CREATE TABLE request_events (
  id          SERIAL PRIMARY KEY,
  request_id  INT NOT NULL REFERENCES requests(id),
  actor_id    INT NOT NULL REFERENCES users(id),
  type        TEXT NOT NULL,
  from_status TEXT,
  to_status   TEXT,
  note        TEXT,
  details     JSONB,
  created_at  TIMESTAMPTZ NOT NULL
);