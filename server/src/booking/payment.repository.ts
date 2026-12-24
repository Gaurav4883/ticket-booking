import { withTransaction } from "../db/transaction.js";
import { findBooking } from "./booking.repository.js";

export async function payBooking(bookingId: string, paymentSucceeded: boolean) {
  return withTransaction(async (client) => {
    // Lock the booking, so two "Pay" clicks run one after the other.
    const { rows } = await client.query(
      `SELECT status, expires_at <= now() AS "timeIsUp"
       FROM bookings WHERE id = $1 FOR UPDATE`,
      [bookingId],
    );
    const booking = rows[0];
    if (!booking) return null;

    if (booking.status !== "pending") return findBooking(client, bookingId);

    // 2. Lock our tickets and check that we still have all of them.
    // Another buyer may have taken them the moment our hold ran out.
    const held = await client.query(
      "SELECT id FROM tickets WHERE booking_id = $1 FOR UPDATE",
      [bookingId],
    );
    const ordered = await client.query(
      "SELECT sum(quantity)::int AS count FROM booking_items WHERE booking_id = $1",
      [bookingId],
    );
    const holdIsLost =
      booking.timeIsUp || held.rows.length !== ordered.rows[0].count;

    // 3. Sell the tickets, or put them back on sale.
    const status = holdIsLost
      ? "expired"
      : paymentSucceeded
        ? "confirmed"
        : "failed";

    if (status === "confirmed") {
      await client.query(
        `UPDATE tickets SET status = 'booked', hold_expires_at = NULL
         WHERE booking_id = $1`,
        [bookingId],
      );
    } else {
      await client.query(
        `UPDATE tickets
         SET status = 'available', booking_id = NULL, hold_expires_at = NULL
         WHERE booking_id = $1`,
        [bookingId],
      );
    }
    await client.query("UPDATE bookings SET status = $2 WHERE id = $1", [
      bookingId,
      status,
    ]);
    return findBooking(client, bookingId);
  });
}
