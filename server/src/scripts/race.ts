import { randomUUID } from "node:crypto";
import { pool } from "../db/pool.js";
import { config } from "../config.js";

// 100 buyers each try to book 1 VIP ticket at the same moment. Only 50 exist.
const BUYERS = 100;

// Start clean. This deletes every booking, so beware: use it on a local database.
await pool.query(
  "UPDATE tickets SET status = 'available', booking_id = NULL, hold_expires_at = NULL",
);

await pool.query("DELETE FROM booking_items");
await pool.query("DELETE FROM bookings");
await pool.end();

const sold: string[] = [];
let soldOut = 0;
let errors = 0;

await Promise.all(
  Array.from({ length: BUYERS }, async (_, i) => {
    const res = await fetch(`http://localhost:${config.PORT}/api/bookings`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": randomUUID(),
      },
      body: JSON.stringify({
        userId: `user-${i}`,
        items: [{ tierId: "VIP", quantity: 1 }],
      }),
    });

    if (res.status === 201) {
      const booking = (await res.json()) as { tickets: string[] };
      sold.push(...booking.tickets);
    } else if (res.status === 409) soldOut++;
    else errors++;
  }),
);

const unique = new Set(sold).size;
console.log({
  bookingsAccepted: sold.length,
  uniqueTickets: unique,
  doubleBooked: sold.length - unique,
  soldOut,
  errors,
});

// Fail loudly if any ticket was sold twice.
if (sold.length !== unique || errors > 0) process.exitCode = 1;
