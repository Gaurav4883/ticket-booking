import { useEffect, useState } from "react";
import { formatPrice, payBooking, type Booking } from "./api";

const RESULT = {
  confirmed: "Booking confirmed. Enjoy the concert!",
  failed: "Payment failed. Your tickets were released.",
  expired: "Your time ran out. The tickets were released.",
};

interface Props {
  booking: Booking;
  onUpdate: (booking: Booking) => void;
  onDone: () => void;
}

export function Checkout({ booking, onUpdate, onDone }: Props) {
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  async function pay(outcome: "success" | "failure") {
    setBusy(true);
    setError("");
    try {
      onUpdate(await payBooking(booking.id, outcome));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (booking.status !== "pending") {
    return (
      <section className="card">
        <h2 role="status">{RESULT[booking.status]}</h2>
        {booking.tickets.length > 0 && (
          <p>Your tickets: {booking.tickets.join(", ")}</p>
        )}
        <button className="primary" onClick={onDone}>
          Back to tickets
        </button>
      </section>
    );
  }

  // The countdown is only a guide. The server decides if the hold has expired.
  const seconds = Math.max(
    0,
    Math.ceil((Date.parse(booking.expiresAt) - now) / 1000),
  );
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

  return (
    <section className="card">
      <h2>Complete your payment</h2>
      <p>Held for you: {booking.tickets.join(", ")}</p>
      <p>
        <strong>{formatPrice(booking.totalCents)}</strong> · {clock} left to pay
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button
          className="primary"
          disabled={busy}
          onClick={() => pay("success")}
        >
          Simulate successful payment
        </button>
        <button disabled={busy} onClick={() => pay("failure")}>
          Simulate failed payment
        </button>
      </div>
    </section>
  );
}
