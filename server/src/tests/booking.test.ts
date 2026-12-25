import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { after, afterEach, test } from "node:test";
import { createApp } from "../app.js";
import { pool } from "../db/pool.js";

// Start the app on any free port, so "pnpm dev" does not need to be running.
const server = createApp().listen(0);
const { port } = server.address() as AddressInfo;
const api = `http://localhost:${port}/api`;

// Every test user starts with this, so we delete only what the tests created.
const PREFIX = "test-";
const newUser = () => PREFIX + randomUUID();

afterEach(async () => {
  const mine = "SELECT id FROM bookings WHERE user_id LIKE $1 || '%'";
  await pool.query(
    `UPDATE tickets SET status = 'available', booking_id = NULL, hold_expires_at = NULL
     WHERE booking_id IN (${mine})`,
    [PREFIX],
  );
  await pool.query(`DELETE FROM booking_items WHERE booking_id IN (${mine})`, [
    PREFIX,
  ]);
  await pool.query("DELETE FROM bookings WHERE user_id LIKE $1 || '%'", [
    PREFIX,
  ]);
});

after(async () => {
  server.close();
  await pool.end();
});

async function send(
  path: string,
  body: string,
  headers: Record<string, string> = {},
) {
  const res = await fetch(api + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body,
  });
  return { status: res.status, body: (await res.json()) as any };
}

const book = (
  items: object[],
  userId = newUser(),
  key: string = randomUUID(),
) =>
  send("/bookings", JSON.stringify({ userId, items }), {
    "Idempotency-Key": key,
  });

const pay = (id: string, outcome = "success") =>
  send(`/bookings/${id}/pay`, JSON.stringify({ outcome }));

const twoGA = [{ tierId: "GA", quantity: 2 }];

test("the same key sent twice at once creates one booking", async () => {
  const user = newUser();
  const key = randomUUID();
  const results = await Promise.all([
    book(twoGA, user, key),
    book(twoGA, user, key),
  ]);

  assert.deepEqual(results.map((r) => r.status).sort(), [200, 201]);
  assert.deepEqual(results[0].body, results[1].body);
});

test("paying twice confirms the booking once", async () => {
  const { body: booking } = await book(twoGA);
  const [a, b] = await Promise.all([pay(booking.id), pay(booking.id)]);

  assert.equal(a.body.status, "confirmed");
  assert.deepEqual(a.body, b.body);
});

test("a failed payment releases the tickets", async () => {
  const { body: booking } = await book(twoGA);
  const { body: paid } = await pay(booking.id, "failure");

  assert.equal(paid.status, "failed");
  assert.deepEqual(paid.tickets, []);
});

test("an expired booking cannot be paid", async () => {
  const { body: booking } = await book(twoGA);
  await pool.query("UPDATE bookings SET expires_at = now() WHERE id = $1", [
    booking.id,
  ]);

  assert.equal((await pay(booking.id)).body.status, "expired");
});

test("a buyer whose ticket was taken by someone else cannot pay", async () => {
  const { body: first } = await book(twoGA);
  // Expire only the ticket hold. The booking still looks valid, so this proves
  // that payment also checks who owns the tickets.
  await pool.query(
    "UPDATE tickets SET hold_expires_at = now() WHERE booking_id = $1",
    [first.id],
  );
  const { body: second } = await book(twoGA);
  assert.deepEqual(second.tickets, first.tickets);

  assert.equal((await pay(first.id)).body.status, "expired");
  const { body: paid } = await pay(second.id);
  assert.equal(paid.status, "confirmed");
  assert.deepEqual(paid.tickets, second.tickets);
});

test("if one tier is sold out, nothing in the order is booked", async () => {
  const tenVIP = { tierId: "VIP", quantity: 10 };
  // 50 VIP tickets exist, so the sixth order of 10 must fail.
  let last = await book([tenVIP]);
  for (let i = 0; i < 5; i++) last = await book([tenVIP]);
  assert.equal(last.status, 409);

  const user = newUser();
  const mixed = await book([{ tierId: "GA", quantity: 2 }, tenVIP], user);
  assert.equal(mixed.status, 409);

  // The booking was inserted before VIP ran out, so finding nothing proves the rollback.
  const saved = await pool.query("SELECT 1 FROM bookings WHERE user_id = $1", [
    user,
  ]);
  assert.equal(saved.rowCount, 0);
});

test("a user can find an unpaid booking again, until it is paid", async () => {
  const user = newUser();
  const findPending = async () => {
    const res = await fetch(`${api}/bookings/pending?userId=${user}`);
    return ((await res.json()) as any).booking;
  };
  const { body: booking } = await book(twoGA, user);
  assert.deepEqual(await findPending(), booking);

  await pay(booking.id);
  assert.equal(await findPending(), null);
});

test("bad requests get a clear JSON error", async () => {
  const valid = JSON.stringify({ userId: newUser(), items: twoGA });

  assert.equal((await send("/bookings", valid)).status, 400); // no key
  assert.equal((await book(twoGA, newUser(), "x".repeat(201))).status, 400); // long key
  assert.equal((await book([...twoGA, ...twoGA])).status, 400); // same tier twice
  assert.equal((await book([{ tierId: "GA", quantity: 0 }])).status, 400);
  assert.equal((await send("/bookings", "{broken")).status, 400);
  assert.equal((await pay(randomUUID())).status, 404); // unknown booking
});
