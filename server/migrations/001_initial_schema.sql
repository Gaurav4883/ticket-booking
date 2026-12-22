-- Prices are in cents, because decimals like 0.1 are not exact in code.
CREATE TABLE tiers (
  id          text    PRIMARY KEY,   -- 'VIP', 'FRONT_ROW', 'GA'
  name        text    NOT NULL,
  price_cents integer NOT NULL CHECK (price_cents > 0),
  sort_order  integer NOT NULL
);

CREATE TABLE bookings (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         text        NOT NULL,
  idempotency_key text        NOT NULL,
  status          text        NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'confirmed', 'failed', 'expired')),
  total_cents     integer     NOT NULL CHECK (total_cents > 0),
  expires_at      timestamptz NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),

  -- A retry sends the same key, so it cannot create a second booking.
  UNIQUE (user_id, idempotency_key)
);

-- What was ordered, and the price at that moment.
CREATE TABLE booking_items (
  booking_id       uuid    NOT NULL REFERENCES bookings (id),
  tier_id          text    NOT NULL REFERENCES tiers (id),
  quantity         integer NOT NULL CHECK (quantity > 0),
  unit_price_cents integer NOT NULL CHECK (unit_price_cents > 0),
  PRIMARY KEY (booking_id, tier_id)
);

-- One row per ticket. It has a single booking_id column,
-- so a ticket can never belong to two bookings at once.
CREATE TABLE tickets (
  id              integer     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tier_id         text        NOT NULL REFERENCES tiers (id),
  label           text        NOT NULL UNIQUE,   -- 'VIP-001'
  status          text        NOT NULL DEFAULT 'available',
  booking_id      uuid        REFERENCES bookings (id),
  hold_expires_at timestamptz,

  -- Reject impossible states, such as a booked ticket with no booking.
  CONSTRAINT ticket_state_is_valid CHECK (
    (status = 'available' AND booking_id IS NULL     AND hold_expires_at IS NULL) OR
    (status = 'held'      AND booking_id IS NOT NULL AND hold_expires_at IS NOT NULL) OR
    (status = 'booked'    AND booking_id IS NOT NULL AND hold_expires_at IS NULL)
  )
);

-- Quickly find unsold tickets in a tier.
CREATE INDEX tickets_unsold_idx ON tickets (tier_id, id) WHERE status <> 'booked';

-- Quickly find the tickets in a booking.
CREATE INDEX tickets_booking_idx ON tickets (booking_id);