import pg from "pg";

//Opening a connection is slow, so requests share a small pool of them.
export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
});
