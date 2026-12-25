import type { Pool, PoolClient } from "pg";
import { pool } from "../db/pool.js";

import { withTransaction } from "../db/transaction.js";

import type { BookingItem } from "./booking.schema.js";

export class SoldOutError extends Error {}

export async function findBooking(
  client: Pool | PoolClient,
  bookingId: string,
) {
  const { rows } = await client.query(
    `SELECT b.id, b.status, b.total_cents AS "totalCents", b.expires_at AS "expiresAt",
            ARRAY(SELECT label FROM tickets WHERE booking_id = b.id ORDER BY id) AS tickets
     FROM bookings b
     WHERE b.id = $1`,
    [bookingId],
  );
  return rows[0];
}

// Lets a user who closed the page come back and finish paying.
export async function findPendingBooking(userId: string) {
  const { rows } = await pool.query(
    `SELECT id FROM bookings
     WHERE user_id = $1 AND status = 'pending' AND expires_at > now()
     ORDER BY created_at DESC
     LIMIT 1`,
    [userId],
  );
  return rows[0] ? findBooking(pool, rows[0].id) : null;
}

export async function createBooking(
  userId: string,
  idempotencyKey: string,
  items: BookingItem[],
) {
  return withTransaction(async (client) => {
    const tiers = await client.query("SELECT id, price_cents FROM tiers");
    const prices = new Map<string, number>(
      tiers.rows.map((t) => [t.id, t.price_cents]),
    );
    const priceOf = (tierId: string) => {
      const price = prices.get(tierId);
      if (price === undefined) throw new Error(`Unknown tier ${tierId}`);
      return price;
    };
    const totalCents = items.reduce(
      (sum, item) => sum + priceOf(item.tierId) * item.quantity,
      0,
    );

    // Create the booking. The user has 5 minutes to pay.
    const inserted = await client.query(
      `INSERT INTO bookings (user_id, idempotency_key, total_cents, expires_at)
           VALUES ($1, $2, $3, now() + interval '5 minutes')
           ON CONFLICT (user_id, idempotency_key) DO NOTHING
           RETURNING id, expires_at AS "expiresAt"`,
      [userId, idempotencyKey, totalCents],
    );
    const booking = inserted.rows[0];

    // No row means this key was already used: return the original booking.
    // If both requests arrive together, the second waits here for the first.
    if (!booking) {
      const existing = await client.query(
        "SELECT id FROM bookings WHERE user_id = $1 AND idempotency_key = $2",
        [userId, idempotencyKey],
      );
      const original = await findBooking(client, existing.rows[0].id);
      return { booking: original, isNew: false };
    }

    // Hold the tickets, one tier at a time.
    for (const item of items) {
      await client.query(
        `INSERT INTO booking_items (booking_id, tier_id, quantity, unit_price_cents)
         VALUES ($1, $2, $3, $4)`,
        [booking.id, item.tierId, item.quantity, priceOf(item.tierId)],
      );

      // PREVENTS DOUBLE-BOOKING
      // FOR UPDATE locks these rows until COMMIT, so nobody else can take them.
      // SKIP LOCKED makes other buyers pick different tickets, not wait for ours.
      const free = await client.query(
        `SELECT id FROM tickets
         WHERE tier_id = $1
           AND (status = 'available'
             OR (status = 'held' AND hold_expires_at <= now()))
         ORDER BY id
         LIMIT $2
         FOR UPDATE SKIP LOCKED`,
        [item.tierId, item.quantity],
      );

      // Not enough left: the error below rolls back the whole booking.
      if (free.rows.length < item.quantity) {
        throw new SoldOutError(`Not enough ${item.tierId} tickets left`);
      }

      await client.query(
        `UPDATE tickets
         SET status = 'held', booking_id = $1, hold_expires_at = $2
         WHERE id = ANY($3)`,
        [booking.id, booking.expiresAt, free.rows.map((t) => t.id)],
      );
    }

    return { booking: await findBooking(client, booking.id), isNew: true };
  });
}
