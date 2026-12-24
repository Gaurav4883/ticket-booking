import type { PoolClient } from "pg";
import { pool } from "./pool.js";

// Runs work inside one transaction: commit if it succeeds, roll back if it throws
export async function withTransaction<T>(
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    // give the connection back, or the pool runs out
    client.release();
  }
}
