import { z } from "zod";

// Never trust the browser: check every request before touching the database
export const createBookingSchema = z.object({
  userId: z.string().min(1).max(100),
  items: z
    .array(
      z.object({
        tierId: z.enum(["VIP", "FRONT_ROW", "GA"]),
        quantity: z.number().int().min(1).max(10),
      }),
    )
    .min(1)
    .refine(
      (items) => new Set(items.map((i) => i.tierId)).size === items.length,
      "Each tier can appear only once",
    ),
});

// Sent as a header. The limit keeps it small enough for the database index.
export const idempotencyKeySchema = z.string().trim().min(1).max(200);

export type BookingItem = z.infer<typeof createBookingSchema>["items"][number];

export const payBookingSchema = z.object({
  outcome: z.enum(["success", "failure"]),
});
