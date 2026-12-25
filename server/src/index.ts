import { createApp } from "./app.js";
import { pool } from "./db/pool.js";
import { config } from "./config.js";

const server = createApp().listen(config.PORT, (err) => {
  if (err) throw err; // for example, the port is already in use
  console.log(`API listening on http://localhost:${config.PORT}`);
});
// On Ctrl+C or a deployment: stop taking new requests, finish the current
// ones, then close the database connections.
function shutDown() {
  server.close(() => void pool.end());
}
process.once("SIGINT", shutDown);
process.once("SIGTERM", shutDown);
