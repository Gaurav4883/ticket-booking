import { Router } from "express";
import { createBooking, SoldOutError } from "./booking.repository.js";
import { createBookingSchema } from "./booking.schema.js";

export const bookingRouter = Router();

bookingRouter.post("/bookings", async (req, res) => {
  const idempotencyKey = req.get("Idempotency-Key");
  const body = createBookingSchema.safeParse(req.body);

  if (!idempotencyKey || !body.success) {
    res.status(400).json({ error: "Invalid booking request" });
    return;
  }

  try {
    const { userId, items } = body.data;
    const booking = await createBooking(userId, idempotencyKey, items);
    res.status(201).json(booking);
  } catch (err) {
    if (!(err instanceof SoldOutError)) throw err;
    // 409 Conflict: the request was valid, but the tickets are gone.
    res.status(409).json({ error: err.message });
  }
});
