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