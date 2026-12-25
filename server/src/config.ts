import { z } from "zod";

// The only file that reads process.env. If a setting is missing or wrong,
// the server stops at startup with a clear error, not later during a booking.
const configSchema = z.object({
  DATABASE_URL: z.url(),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
});

export const config = configSchema.parse(process.env);
