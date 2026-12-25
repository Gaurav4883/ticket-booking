import type { PoolClient } from "pg";
import { pool } from "./pool.js";

// Runs work inside one transaction: commit if it succeeds, roll back if it throws.
export async function withTransaction<T>(
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let connectionIsBroken = false;
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    // If ROLLBACK also fails, the connection is dead. Postgres has already
    // undone the work, so report the original error, not this second one.
    await client.query("ROLLBACK").catch(() => {
      connectionIsBroken = true;
    });
    throw err;
  } finally {
    // Return a healthy connection to the pool, or destroy a broken one.
    client.release(connectionIsBroken);
  }
}
