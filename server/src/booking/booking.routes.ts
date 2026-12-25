import { Router } from "express";
import { z } from "zod";
import {
  createBooking,
  findPendingBooking,
  SoldOutError,
} from "./booking.repository.js";
import {
  createBookingSchema,
  payBookingSchema,
  idempotencyKeySchema,
} from "./booking.schema.js";
import { payBooking } from "./payment.repository.js";

export const bookingRouter = Router();

bookingRouter.post("/bookings", async (req, res) => {
  const key = idempotencyKeySchema.safeParse(req.get("Idempotency-Key"));
  const body = createBookingSchema.safeParse(req.body);

  if (!key.success || !body.success) {
    res.status(400).json({ error: "Invalid booking request" });
    return;
  }

  try {
    const { userId, items } = body.data;
    const { booking, isNew } = await createBooking(userId, key.data, items);
    // 201 = created now. 200 = a retry, so this is the original booking.
    res.status(isNew ? 201 : 200).json(booking);
  } catch (err) {
    if (!(err instanceof SoldOutError)) throw err;
    // 409 Conflict: the request was valid, but the tickets are gone.
    res.status(409).json({ error: err.message });
  }
});

bookingRouter.get("/bookings/pending", async (req, res) => {
  const userId = z.string().min(1).max(100).safeParse(req.query.userId);
  if (!userId.success) {
    res.status(400).json({ error: "userId is required" });
    return;
  }
  res.json({ booking: await findPendingBooking(userId.data) });
});

// The caller chooses the payment result, because there is no real provider.
bookingRouter.post("/bookings/:id/pay", async (req, res) => {
  const id = z.uuid().safeParse(req.params.id);
  const body = payBookingSchema.safeParse(req.body);
  if (!id.success || !body.success) {
    res.status(400).json({ error: "Invalid payment request" });
    return;
  }

  const booking = await payBooking(id.data, body.data.outcome === "success");
  if (!booking) {
    res.status(404).json({ error: "Booking not found" });
    return;
  }
  res.json(booking);
});
