import { readdir, readFile } from "node:fs/promises";
import { pool } from "./pool.js";

// this code runs each .sql file in migrations/ once in filename order.
const folder = new URL("../../migrations/", import.meta.url);
const client = await pool.connect();

try {
  await client.query("BEGIN");
  await client.query(
    "CREATE TABLE IF NOT EXISTS schema_migrations (filename text PRIMARY KEY)",
  );

  const files = (await readdir(folder))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of files) {
    const done = await client.query(
      "SELECT 1 FROM schema_migrations WHERE filename = $1",
      [file],
    );
    if (done.rowCount) continue;

    await client.query(await readFile(new URL(file, folder), "utf8"));
    await client.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
    console.log(`Applied ${file}`);
  }

  await client.query("COMMIT");
  console.log("Database is up to date");
} catch (err) {
  // Any failure undoes everything, so we never have half-created tables
  await client.query("ROLLBACK");
  throw err;
} finally {
  client.release();
  await pool.end();
}
