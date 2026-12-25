import express, { type ErrorRequestHandler } from "express";
import { bookingRouter } from "./booking/booking.routes.js";
import { catalogRouter } from "./catalog/catalog.routes.js";

const handleError: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) return next(err);

  if (err.status >= 400 && err.status < 500) {
    res.status(err.status).json({ error: "Invalid request" });
    return;
  }

  console.error(err);
  res.status(500).json({ error: "Something went wrong. Please try again." });
};

// Separate from index.ts, so tests can start the app on their own port.
export function createApp() {
  const app = express();
  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.use("/api", catalogRouter);
  app.use("/api", bookingRouter);
  app.use(handleError);
  return app;
}
