# Concert Ticket Booking

Book VIP ($100), Front Row ($50) and General Admission ($10) tickets, without ever selling the same ticket twice.

**Stack:** React, TypeScript, Vite · Node.js, Express · PostgreSQL

## Run it

You need Node.js 22+, pnpm and Docker.

```bash
docker compose up -d --wait

cd server
cp .env.example .env
pnpm install
pnpm migrate
pnpm seed
pnpm dev
```

In a second terminal, from the project root:

```bash
cd web
pnpm install
pnpm dev
```

Open http://localhost:5173. To act as a second buyer, use a private window.

If port 4000 is taken, change `PORT` in `server/.env` and set `API_URL` to match in `web/.env` (see `web/.env.example`).

### Tests

Inside `server`, with the database running:

```bash
pnpm test   # retries, stolen holds, rollback, payment and bad requests
pnpm race   # 100 buyers want 50 VIP tickets at once (needs pnpm dev, resets local bookings)
```

## How it works

1. The user picks quantities, and the server holds tickets for 5 minutes.
2. The user pays (simulated). Success books the tickets, and failure releases them.
3. If the user closes the page, they return to the same payment screen until the hold expires.

| Method | Path                            | Purpose                                                   |
| ------ | ------------------------------- | --------------------------------------------------------- |
| GET    | `/api/tiers`                    | Price and quantity left per tier                          |
| GET    | `/api/tickets`                  | Every available ticket                                    |
| POST   | `/api/bookings`                 | Hold tickets (needs an `Idempotency-Key` header)          |
| GET    | `/api/bookings/pending?userId=` | The user's unpaid booking, if any                         |
| POST   | `/api/bookings/:id/pay`         | Send `{"outcome": "success"}` or `{"outcome": "failure"}` |

Try it from a Bash terminal. The first command returns a booking `id` to use in the second.

```bash
curl -X POST http://localhost:4000/api/bookings \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: order-1" \
  -d '{"userId": "demo", "items": [{"tierId": "FRONT_ROW", "quantity": 2}, {"tierId": "GA", "quantity": 3}]}'

curl -X POST http://localhost:4000/api/bookings/BOOKING_ID/pay \
  -H "Content-Type: application/json" \
  -d '{"outcome": "success"}'
```

**Assumptions:** one concert, tickets assigned by the system, at most 10 per tier in one booking, and prices in USD. Users are mocked, so the API trusts the `userId` it receives.

## Preventing double-booking

Two requests can both read a ticket as free before either one saves. I reproduced this first:

![Race test before the fix](docs/race-before-fix.png)

The fix is to find and hold tickets in one transaction, using row locks:

```sql
SELECT id FROM tickets
WHERE tier_id = $1
  AND (status = 'available' OR (status = 'held' AND hold_expires_at <= now()))
ORDER BY id LIMIT $2
FOR UPDATE SKIP LOCKED
```

`FOR UPDATE` stops anyone else from taking the rows until we commit. `SKIP LOCKED` sends other buyers to different tickets, so they don't wait. The same test now sells exactly 50 tickets and rejects the other 50 buyers:

![Race test after the fix](docs/race-after-fix.png)

| Case                              | Protection                                                                  |
| --------------------------------- | --------------------------------------------------------------------------- |
| Not enough tickets in one tier    | The whole booking rolls back                                                |
| The request is sent twice         | One idempotency key per order returns the original booking                  |
| "Pay" is clicked twice            | The booking row is locked, so the second click changes nothing              |
| Payment arrives late              | The server checks the deadline and that the booking still owns every ticket |
| The server hangs in a transaction | Postgres ends it after 5 seconds and frees the locks                        |
| Server clocks disagree            | Every expiry check uses the Postgres clock, never the app server's          |

## Decisions and trade-offs

| Decision                                 | Why                                                                           | Cost                                                                |
| ---------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Row locks in Postgres, not Redis         | The lock and the data commit together                                         | Bookings are limited by one primary database                        |
| Pessimistic, not optimistic locking      | Clashes are common in a popular sale, so optimistic locking would retry a lot | Rows stay locked for a short transaction                            |
| `SKIP LOCKED`                            | Buyers don't queue for the same rows                                          | If another booking rolls back, a buyer may see "sold out" too early |
| One row per ticket, not a counter        | Buyers lock different rows, and each ticket has a clear owner                 | More rows to store and count                                        |
| Hold first, then pay                     | No connection or lock is kept while the user pays                             | Unpaid tickets are unavailable for up to 5 minutes                  |
| Expired holds count as free in the query | Sales stay correct without a background job                                   | Unpaid bookings stay `pending` until a cleanup job tidies them      |
| Raw SQL, not an ORM                      | The locking is easy to review                                                 | Row types are not checked automatically                             |
| Refresh every 5 seconds, not WebSockets  | Simple and easy to cache                                                      | The list can be a few seconds old                                   |

## Scaling design

This section describes the design for production. It is not implemented here.

```
Users → CDN → Waiting room → Load balancer → API servers (3 zones) → PgBouncer → Postgres primary
                                                   │                                ├→ Standby (another zone)
                                                   └→ Redis                         └→ Replica (another region)
```

### 1M daily users, 50,000 at once

- **Reads:** 50,000 users making 2 requests every 5 seconds is about 20,000 requests per second. Everyone sees the same list, so the CDN caches it for 1 to 2 seconds and few requests reach the API.
- **Writes:** the hard moment is the start of a sale. 50,000 bookings in one minute is about 830 per second.
- **Waiting room:** lets users in at a rate the database can handle, so a rush becomes a queue and not an outage.
- **Rate limits:** per user and per IP, to stop bots from holding many tickets. With real login, I would also allow only one unpaid booking per user.
- **Redis:** stores cached counts, rate limits and the waiting room. It never decides who gets a ticket, because a Redis lock can expire or be lost in a failover.
- **Connections:** PgBouncer in transaction mode lets many API servers share a small number of database connections.
- **Large venues:** the app returns every available ticket, which is fine for 650. For 50,000 seats, I would send counts per tier and load tickets by page or section.
- **Message queue:** handles work after booking, such as emails, PDF tickets and payment reminders, so it never slows a booking.
- **Services:** I would start with one well-organised application, and split out booking only when load or team size requires it.

### Global users

The CDN serves the app and ticket list close to each user. All bookings for a concert go to one primary region. Distant users wait slightly longer, but two regions can never sell the same ticket.

### Availability: 99.99%, about 52 minutes of downtime a year

- API servers keep no state and run in three zones. The load balancer removes unhealthy ones.
- Postgres has a synchronous standby in another zone with automatic failover, so committed bookings are not lost.
- A replica in another region covers the loss of a whole region. It is slightly behind, so the latest bookings could be lost, and switching takes minutes. I would pause sales and check payment records before reopening.
- To limit the damage, each concert can have its own home region, so one region failing affects only its concerts. A database such as CockroachDB or Spanner can survive losing a region, but every booking becomes slower.
- If the database is down, the CDN still shows the ticket list while booking is paused.
- Canary releases, fast rollback and alerts on booking errors and latency limit the damage from a bad deployment.

### Performance: booking p95 under 500ms

| Step                         | Target      |
| ---------------------------- | ----------- |
| Network, for a distant user  | up to 300ms |
| API and database transaction | up to 100ms |
| Spare                        | 100ms       |

The transaction is short, uses indexes, doesn't queue for popular tickets and never waits for a payment provider. The API and primary database run in the same region. These are targets, which I would confirm with a load test.

## What I would add next

## What I would add next

- Real payments, with an automatic refund if the hold expired during payment
- Login, so the API no longer trusts the `userId` it receives
- A concert table and seat selection
- Reject a reused idempotency key when the order is different
- Structured logs, metrics and tracing
- Tests in CI on every pull request
- A service layer and separate `payments` module once booking coordinates external providers, queues, or webhooks
- Move `tests/` and `scripts/` out of `server/src/` (or exclude them from `tsconfig.json`) so they are not compiled into `dist/`
- Feature folders on the frontend (for example, `features/catalog/` and `features/checkout/`) once the UI grows beyond a few files
