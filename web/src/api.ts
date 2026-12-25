export interface Tier {
  id: string;
  name: string;
  priceCents: number;
  available: number;
}

export interface Ticket {
  id: number;
  label: string;
  tierId: string;
}

export interface Booking {
  id: string;
  status: "pending" | "confirmed" | "failed" | "expired";
  totalCents: number;
  expiresAt: string;
  tickets: string[];
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, options).catch(() => {
    throw new Error("Could not reach the server. Please try again.");
  });
  const body = await res.json().catch(() => null);
  if (!res.ok)
    throw new Error(body?.error ?? "Something went wrong. Please try again.");
  return body as T;
}

export async function getCatalog() {
  const [{ tiers }, { tickets }] = await Promise.all([
    request<{ tiers: Tier[] }>("/tiers"),
    request<{ tickets: Ticket[] }>("/tickets"),
  ]);
  return { tiers, tickets };
}

export function createBooking(
  userId: string,
  items: { tierId: string; quantity: number }[],
  idempotencyKey: string,
) {
  return request<Booking>("/bookings", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify({ userId, items }),
  });
}

export function getPendingBooking(userId: string) {
  return request<{ booking: Booking | null }>(
    `/bookings/pending?userId=${encodeURIComponent(userId)}`,
  );
}

export function payBooking(bookingId: string, outcome: "success" | "failure") {
  return request<Booking>(`/bookings/${bookingId}/pay`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ outcome }),
  });
}

// All users see US dollars, whatever country they are in.
const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});
export const formatPrice = (cents: number) => usd.format(cents / 100);
