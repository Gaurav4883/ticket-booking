import { formatPrice, type Ticket, type Tier } from "./api";

// The server allows at most 10 tickets per tier in one booking.
const MAX_PER_TIER = 10;

interface Props {
  tier: Tier;
  tickets: Ticket[];
  quantity: number;
  onChange: (quantity: number) => void;
}

export function TierCard({ tier, tickets, quantity, onChange }: Props) {
  const max = Math.min(MAX_PER_TIER, tier.available);

  return (
    <section className="card">
      <div className="row">
        <div>
          <h2>{tier.name}</h2>
          <p className="muted">
            {formatPrice(tier.priceCents)} ·{" "}
            {tier.available > 0 ? `${tier.available} left` : "Sold out"}
          </p>
        </div>
        <div className="stepper">
          <button
            aria-label={`Remove one ${tier.name} ticket`}
            disabled={quantity === 0}
            onClick={() => onChange(quantity - 1)}
          >
            −
          </button>
          <span aria-live="polite">{quantity}</span>
          <button
            aria-label={`Add one ${tier.name} ticket`}
            disabled={quantity >= max}
            onClick={() => onChange(quantity + 1)}
          >
            +
          </button>
        </div>
      </div>
      <ul className="tickets" aria-label={`Available ${tier.name} tickets`}>
        {tickets.map((ticket) => (
          <li key={ticket.id}>{ticket.label}</li>
        ))}
      </ul>
    </section>
  );
}
