import { useEffect, useState } from "react";
import { api, messageOf, type Order } from "./api";
import { FoodArt } from "./FoodArt";
import { Genie } from "./Genie";
import { OrderCard } from "./OrderCard";

const DATE = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const isActive = (order: Order) => order.status !== "DELIVERED" && order.status !== "CANCELLED";
const listOf = (order: Order) => order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ");

/** Past orders. Ordering again goes through Genie, so prices, allergies and the final yes are checked as always. */
export function OrdersPage({ onAsk }: { onAsk: (text: string) => void }) {
  const [orders, setOrders] = useState<Order[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    api<Order[]>("/orders").then(setOrders, (e) => setError(messageOf(e)));
  }, []);

  if (error) return <main className="page"><p role="alert" className="error">{error}</p></main>;
  if (!orders) return <main className="page" aria-busy="true" />;
  if (!orders.length) {
    return (
      <main className="page nothing">
        <Genie />
        <h1>No orders yet</h1>
        <p>Your first one will show up here, with live tracking.</p>
        <button onClick={() => onAsk("What is good for right now?")}>Ask Genie for something good</button>
      </main>
    );
  }
  const active = orders.filter(isActive);
  const past = orders.filter((o) => !isActive(o));
  return (
    <main className="page orders">
      {active.length > 0 && <h1>On the way</h1>}
      {active.map((order) => <OrderCard key={order.order_id} initial={order} />)}
      {past.length > 0 && <h1>Past orders</h1>}
      <ul>
        {past.map((order) => (
          <li key={order.order_id} className="past">
            <FoodArt name={order.items[0]?.name ?? ""} />
            <div>
              <strong>{listOf(order)}</strong>
              <p className="muted">{order.restaurant.name} · {DATE.format(new Date(order.placed_at))}{order.status === "CANCELLED" && " · Cancelled"}</p>
            </div>
            <b className="amount">₹{order.total}</b>
            <button className="quiet" onClick={() => onAsk(`Order this again from ${order.restaurant.name}: ${listOf(order)}`)}>Order again</button>
          </li>
        ))}
      </ul>
    </main>
  );
}
