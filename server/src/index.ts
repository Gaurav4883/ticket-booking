import express from "express";
import { catalogRouter } from "./catalog/catalog.routes.js";
import { bookingRouter } from "./booking/booking.routes.js";

const app = express();
const PORT = 4000;

app.use(express.json()); // reads JSON bodies, needed for booking later

//check that the server is alive or not
app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.use("/api", catalogRouter);
app.use("/api", bookingRouter);

app.listen(PORT, () => {
  console.log(`API listening on http://localhost:${PORT}`);
});
