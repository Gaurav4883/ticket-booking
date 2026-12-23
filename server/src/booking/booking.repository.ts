import { pool } from "../db/pool.js";
import type { BookingItem } from "./booking.schema.js";

export class SoldOutError extends Error {}

export async function createBooking(
  userId: string,
  idempotencyKey: string,
  items: BookingItem[],
) {
  // One transaction must use one connection, so we take a client from the pool.
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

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

    // secondly, create the booking. The user has 5 minutes to pay.
    const inserted = await client.query(
      `INSERT INTO bookings (user_id, idempotency_key, total_cents, expires_at)
       VALUES ($1, $2, $3, now() + interval '5 minutes')
       RETURNING id, status, total_cents AS "totalCents", expires_at AS "expiresAt"`,
      [userId, idempotencyKey, totalCents],
    );
    const booking = inserted.rows[0];

    // hold the tickets, one tier at a time.
    const tickets: string[] = [];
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
             OR (status = 'held' AND hold_expires_at < now()))
         ORDER BY id
         LIMIT $2
         FOR UPDATE SKIP LOCKED`,
        [item.tierId, item.quantity],
      );

      // Not enough left: the error below rolls back the whole booking.
      if (free.rows.length < item.quantity) {
        throw new SoldOutError(`Not enough ${item.tierId} tickets left`);
      }

      const held = await client.query(
        `UPDATE tickets
         SET status = 'held', booking_id = $1, hold_expires_at = $2
         WHERE id = ANY($3)
         RETURNING label`,
        [booking.id, booking.expiresAt, free.rows.map((t) => t.id)],
      );
      tickets.push(...held.rows.map((t) => t.label));
    }

    await client.query("COMMIT");
    return { ...booking, tickets };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    // Always give the connection back, or the pool runs out.
    client.release();
  }
}
