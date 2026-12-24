import { useEffect, useState, type CSSProperties } from "react";
import { api, messageOf, type Order } from "./api";

const STAGES: [Order["status"], string][] = [
  ["PLACED", "Placed"], ["ACCEPTED", "Accepted"], ["PREPARING", "Cooking"], ["OUT_FOR_DELIVERY", "On the way"], ["DELIVERED", "Delivered"],
];

/** An order inside the chat. The server pushes each change, so it updates by itself. */
export function OrderCard({ initial }: { initial: Order }) {
  const [order, setOrder] = useState(initial);
  const [error, setError] = useState("");

  useEffect(() => {
    const events = new EventSource(`/api/orders/${initial.order_id}/events`);
    events.onmessage = (event) => {
      const next: Order = JSON.parse(event.data);
      setOrder(next);
      if (next.status === "DELIVERED" || next.status === "CANCELLED") events.close();
    };
    return () => events.close();
  }, [initial.order_id]);

  const cancel = () => api<Order>(`/orders/${order.order_id}/cancel`, "POST").then(setOrder, (e) => setError(messageOf(e)));
  const reached = STAGES.findIndex(([status]) => status === order.status);

  return (
    <section className="order" aria-live="polite">
      <p className="muted">{order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}</p>
      <p className="where-from"><strong>{order.restaurant.name}</strong> <span className="amount">₹{order.total}</span></p>
      {order.status === "CANCELLED" ? (
        <p className="error">This order was cancelled.</p>
      ) : (
        <>
          <div className="road" style={{ "--reached": reached / (STAGES.length - 1) } as CSSProperties}><i /><span aria-hidden="true">🛵</span></div>
          <ol className="stages">
            {STAGES.map(([status, label], i) => (
              <li key={status} className={i <= reached ? "reached" : ""} aria-current={i === reached ? "step" : undefined}>{label}</li>
            ))}
          </ol>
          <p className="muted">{order.status === "DELIVERED" ? "Enjoy your meal!" : `About ${order.minutes_left} min left`}</p>
        </>
      )}
      {order.can_cancel && <button className="quiet" onClick={cancel}>Cancel order</button>}
      {error && <p role="alert" className="error">{error}</p>}
    </section>
  );
}
