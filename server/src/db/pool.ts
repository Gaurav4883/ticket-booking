import pg from "pg";
import { config } from "../config.js";

// Opening a connection is slow, so requests share a small pool of them.
export const pool = new pg.Pool({
  connectionString: config.DATABASE_URL,
  max: 10,
  // If every connection is busy, fail after 3 seconds instead of waiting forever.
  connectionTimeoutMillis: 3_000,
  // If our code hangs inside a transaction, Postgres ends it and frees the locks.
  idle_in_transaction_session_timeout: 5_000,
  // Stop any query that runs too long, or waits too long for a lock.
  statement_timeout: 5_000,
  lock_timeout: 3_000,
});

// A lost connection must not crash the server, whether it was idle or in use.
const logLostConnection = (err: Error) =>
  console.error("Database connection lost:", err.message);
pool.on("error", logLostConnection);
pool.on("connect", (client) => client.on("error", logLostConnection));
