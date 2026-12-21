import type { Cart } from "./api";

const LABEL = { veg: "Vegetarian", egg: "Contains egg", nonveg: "Non-vegetarian" };

export function CartTicket({ cart }: { cart: Cart | null }) {
  const empty = !cart?.items.length;
  const over = cart?.default_budget != null && cart.total > cart.default_budget;
  return (
    <aside className={empty ? "ticket empty" : "ticket"} aria-label="Your cart" aria-live="polite">
      <h2>Your cart</h2>
      {empty ? (
        <p className="muted">Nothing here yet. Dishes appear as Genie adds them.</p>
      ) : (
        <>
          <p className="from">{cart.restaurant?.name}</p>
          <ul>
            {cart.items.map((item) => (
              <li key={item.dish_id}>
                {/* The square-and-dot mark printed on food packs in India. */}
                <span className={`mark ${item.veg_type}`} role="img" aria-label={LABEL[item.veg_type]} title={LABEL[item.veg_type]} />
                <span>{item.quantity} × {item.name}</span>
                <span className="amount">₹{item.line_total}</span>
              </li>
            ))}
          </ul>
          <p className="total"><span>Total</span><span className="amount">₹{cart.total}</span></p>
          <p className="muted">Arrives about {cart.eta_minutes} minutes after ordering</p>
          {over && <p className="warn">Above your usual ₹{cart.default_budget}. Genie will ask twice.</p>}
          {cart.problems.map((p) => <p key={p.message} className="error">{p.message}</p>)}
        </>
      )}
    </aside>
  );
}
