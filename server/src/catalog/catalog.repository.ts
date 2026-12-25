import { pool } from "../db/pool.js";

// Free = nobody has it, or someone held it but did not pay in time.
const IS_FREE = `(t.status = 'available'
  OR (t.status = 'held' AND t.hold_expires_at <= now()))`;

export async function listTiers() {
  const { rows } = await pool.query(
    `SELECT tiers.id,
            tiers.name,
            tiers.price_cents AS "priceCents",
            count(t.id) FILTER (WHERE ${IS_FREE})::int AS available
     FROM tiers
     LEFT JOIN tickets t ON t.tier_id = tiers.id
     GROUP BY tiers.id
     ORDER BY tiers.sort_order`,
  );
  return rows;
}

// No locks here, so this list can be slightly out of date.
// That is fine for display: the booking transaction makes the real decision
export async function listAvailableTickets() {
  const { rows } = await pool.query(
    `SELECT t.id, t.label, t.tier_id AS "tierId"
     FROM tickets t
     WHERE ${IS_FREE}
     ORDER BY t.id`,
  );
  return rows;
}
