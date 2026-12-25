import { useCallback, useEffect, useRef, useState } from "react";
import {
  createBooking,
  formatPrice,
  getCatalog,
  getPendingBooking,
  type Booking,
  type Ticket,
  type Tier,
} from "./api";
import { TierCard } from "./TierCard";
import { Checkout } from "./Checkout";

// Mocked user, saved in the browser so we recognise them when they come back.
function getUserId() {
  const saved = localStorage.getItem("userId");
  if (saved) return saved;
  const created = `user-${crypto.randomUUID()}`;
  localStorage.setItem("userId", created);
  return created;
}

const USER_ID = getUserId();

export default function App() {
  const [catalog, setCatalog] = useState<{
    tiers: Tier[];
    tickets: Ticket[];
  }>();

  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [booking, setBooking] = useState<Booking>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);

  // One key per order. A retry of the same order reuses it.
  const orderKey = useRef(crypto.randomUUID());

  const refresh = useCallback(
    () =>
      getCatalog()
        .then((latest) => {
          setCatalog(latest);
          setOffline(false);
        })
        .catch(() => setOffline(true)),
    [],
  );

  // Other people are buying too, so refresh the list every 5 seconds.
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 5000);
    return () => clearInterval(timer);
  }, [refresh]);

  // If the user left before paying, take them back to their held tickets.
  useEffect(() => {
    getPendingBooking(USER_ID)
      .then(({ booking }) =>
        setBooking((current) => current ?? booking ?? undefined),
      )
      .catch(() => {}); // not critical: they can still see and book tickets
  }, []);

  function changeQuantity(tierId: string, quantity: number) {
    setQuantities({ ...quantities, [tierId]: quantity });
    orderKey.current = crypto.randomUUID(); // a different order needs a new key
  }

  async function book() {
    const items = Object.entries(quantities)
      .filter(([, quantity]) => quantity > 0)
      .map(([tierId, quantity]) => ({ tierId, quantity }));

    setBusy(true);
    setError("");
    try {
      setBooking(await createBooking(USER_ID, items, orderKey.current));
      setQuantities({});
      orderKey.current = crypto.randomUUID();
    } catch (err) {
      // The key stays the same, so clicking Book again is safe.
      setError((err as Error).message);
    } finally {
      setBusy(false);
      refresh();
    }
  }

  function backToTickets() {
    setBooking(undefined);
    refresh();
  }

  const totalCents = (catalog?.tiers ?? []).reduce(
    (sum, tier) => sum + tier.priceCents * (quantities[tier.id] ?? 0),
    0,
  );

  return (
    <main>
      <h1>Concert Tickets</h1>
      {offline && (
        <p className="error" role="alert">
          Could not load tickets. Retrying...
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {booking ? (
        <Checkout
          booking={booking}
          onUpdate={setBooking}
          onDone={backToTickets}
        />
      ) : !catalog ? (
        <p>Loading tickets...</p>
      ) : (
        <>
          {catalog.tiers.map((tier) => (
            <TierCard
              key={tier.id}
              tier={tier}
              tickets={catalog.tickets.filter((t) => t.tierId === tier.id)}
              quantity={quantities[tier.id] ?? 0}
              onChange={(quantity) => changeQuantity(tier.id, quantity)}
            />
          ))}
          <div className="row">
            <strong>Total: {formatPrice(totalCents)}</strong>
            <button
              className="primary"
              disabled={busy || totalCents === 0}
              onClick={book}
            >
              {busy ? "Booking..." : "Book tickets"}
            </button>
          </div>
        </>
      )}
    </main>
  );
}
