import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { pool } from "../db/pool.js";

async function post(
  path: string,
  body: object,
  key = randomUUID(),
): Promise<any> {
  const res = await fetch(`http://localhost:4000/api${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    body: JSON.stringify(body),
  });
  return res.json();
}

const order = { userId: "test-user", items: [{ tierId: "GA", quantity: 2 }] };

after(() => pool.end());

test("the same key sent twice at once creates one booking", async () => {
  const key = randomUUID();
  const [a, b] = await Promise.all([
    post("/bookings", order, key),
    post("/bookings", order, key),
  ]);
  assert.equal(a.id, b.id);
  assert.deepEqual(a.tickets, b.tickets);
});

test("paying twice confirms the booking once", async () => {
  const booking = await post("/bookings", order);
  const pay = () => post(`/bookings/${booking.id}/pay`, { outcome: "success" });
  const [a, b] = await Promise.all([pay(), pay()]);
  assert.equal(a.status, "confirmed");
  assert.deepEqual(a, b);
});

test("a failed payment releases the tickets", async () => {
  const booking = await post("/bookings", order);
  const paid = await post(`/bookings/${booking.id}/pay`, {
    outcome: "failure",
  });
  assert.equal(paid.status, "failed");
  assert.deepEqual(paid.tickets, []);
});

test("an expired booking cannot be paid", async () => {
  const booking = await post("/bookings", order);
  await pool.query("UPDATE bookings SET expires_at = now() WHERE id = $1", [
    booking.id,
  ]);
  const paid = await post(`/bookings/${booking.id}/pay`, {
    outcome: "success",
  });
  assert.equal(paid.status, "expired");
  assert.deepEqual(paid.tickets, []);
});

test("a user can find an unpaid booking again, until it is paid", async () => {
  const userId = `user-${randomUUID()}`;
  const findPending = async (): Promise<any> => {
    const res = await fetch(
      `http://localhost:4000/api/bookings/pending?userId=${userId}`,
    );
    return (await res.json()).booking;
  };

  const booking = await post("/bookings", { ...order, userId });
  assert.deepEqual(await findPending(), booking);

  await post(`/bookings/${booking.id}/pay`, { outcome: "success" });
  assert.equal(await findPending(), null);
});
