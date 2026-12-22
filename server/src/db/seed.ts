import { pool } from "./pool.js";

const tiers = [
  { id: "VIP", name: "VIP", priceCents: 10000, quantity: 50, prefix: "VIP" },
  {
    id: "FRONT_ROW",
    name: "Front Row",
    priceCents: 5000,
    quantity: 100,
    prefix: "FR",
  },
  {
    id: "GA",
    name: "General Admission",
    priceCents: 1000,
    quantity: 500,
    prefix: "GA",
  },
];

// safe to run twice: ON CONFLICT DO NOTHING skips rows that already exist
// so seeding again never resets a sold ticket
for (const [index, tier] of tiers.entries()) {
  await pool.query(
    `INSERT INTO tiers (id, name, price_cents, sort_order)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (id) DO NOTHING`,
    [tier.id, tier.name, tier.priceCents, index],
  );

  // generate_series gives 1, 2, 3... and lpad turns 1 into 001.
  await pool.query(
    `INSERT INTO tickets (tier_id, label)
     SELECT $1, $2 || '-' || lpad(n::text, 3, '0')
     FROM generate_series(1, $3::int) AS n
     ON CONFLICT (label) DO NOTHING`,
    [tier.id, tier.prefix, tier.quantity],
  );
}

console.log("Seed complete");
await pool.end();
