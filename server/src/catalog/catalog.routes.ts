import { Router } from "express";
import { listAvailableTickets, listTiers } from "./catalog.repository.js";

export const catalogRouter = Router();

catalogRouter.get("/tiers", async (_req, res) => {
  res.json({ currency: "USD", tiers: await listTiers() });
});

catalogRouter.get("/tickets", async (_req, res) => {
  res.json({ tickets: await listAvailableTickets() });
});
