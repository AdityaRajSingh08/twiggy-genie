import { readFileSync } from "node:fs";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { app, bearer, db, newUser } from "./helpers.js";

afterAll(() => db.end());

const raw = (file: string) => JSON.parse(readFileSync(new URL(`../data/${file}.json`, import.meta.url), "utf8"));
const restaurants = new Map<string, any>(raw("restaurants").map((r: any) => [r.id, r]));
const dishes: any[] = raw("dishes");
/** Finds a real dish in the official data by its properties. */
const pick = (test: (dish: any, restaurant: any) => boolean) => {
  const dish = dishes.find((d) => test(d, restaurants.get(d.restaurant_id)));
  if (!dish) throw new Error("No such dish in the dataset");
  return dish;
};
const inPune = (r: any) => r.city === "Pune" && r.is_open;
const cheap = pick((d, r) => inPune(r) && d.veg_type === "veg" && d.price < 200);
const sameKitchen = pick((d) => d.restaurant_id === cheap.restaurant_id && d.id !== cheap.id && d.veg_type === "veg");
const otherKitchen = pick((d, r) => inPune(r) && d.restaurant_id !== cheap.restaurant_id && d.veg_type === "veg");

function client(token: string) {
  const call = (method: "get" | "post" | "put" | "delete", path: string, body?: object) => {
    const req = request(app)[method](path).set("Authorization", bearer(token));
    return body ? req.send(body) : req;
  };
  return {
    call,
    add: (dish_id: string, extra: object = {}) => call("post", "/api/cart/items", { dish_id, ...extra }),
    cart: async () => (await call("get", "/api/cart")).body,
    preview: (body: object = {}) => call("post", "/api/orders/preview", body),
    place: (confirmation_id: string) => call("post", "/api/orders", { confirmation_id }),
    orders: async () => (await call("get", "/api/orders")).body,
  };
}
const user = async (profile: object = {}) => client((await newUser({ city: "Pune", ...profile })).token);
const codeOf = (res: any) => [res.status, res.body.error?.code];

describe("cart", () => {
  it("adds, updates and removes dishes with a correct total", async () => {
    const u = await user({ defaultBudget: 5000 });
    await u.add(cheap.id).expect(200);
    await u.add(cheap.id, { quantity: 2 }).expect(200);
    await u.add(sameKitchen.id).expect(200);
    let cart = await u.cart();
    expect(cart.items.map((i: any) => [i.dish_id, i.quantity])).toEqual([[cheap.id, 3], [sameKitchen.id, 1]]);
    expect(cart.total).toBe(cheap.price * 3 + sameKitchen.price);
    expect(cart.remaining_budget).toBe(5000 - cart.total);
    await u.add(cheap.id, { quantity: 2, mode: "set" }).expect(200);
    await u.add(sameKitchen.id, { quantity: 0, mode: "set" }).expect(200);
    cart = await u.cart();
    expect(cart.items.map((i: any) => [i.dish_id, i.quantity])).toEqual([[cheap.id, 2]]);
  });

  it("counts simultaneous adds correctly", async () => {
    const u = await user();
    await Promise.all([1, 2, 3, 4, 5].map(() => u.add(cheap.id).expect(200)));
    expect((await u.cart()).items[0].quantity).toBe(5);
  });

  it("keeps one restaurant per cart, and switches only when asked", async () => {
    const u = await user();
    await u.add(cheap.id);
    expect(codeOf(await u.add(otherKitchen.id))).toEqual([409, "DIFFERENT_RESTAURANT"]);
    const res = await u.add(otherKitchen.id, { replace_cart: true }).expect(200);
    expect(res.body.items.map((i: any) => i.dish_id)).toEqual([otherKitchen.id]);
  });

  it("does not lose the old cart when switching fails", async () => {
    const u = await user();
    await u.add(cheap.id);
    const meat = pick((d, r) => inPune(r) && d.veg_type === "nonveg");
    expect(codeOf(await u.add(meat.id, { replace_cart: true }))).toEqual([409, "DIET_CONFLICT"]);
    expect((await u.cart()).items).toHaveLength(1);
  });

  it.each<[string, object, (d: any, r: any) => boolean, string]>([
    ["an allergen", { diet: "nonveg", allergens: ["groundnut"] }, (d, r) => inPune(r) && d.allergens.includes("peanut"), "ALLERGEN_CONFLICT"],
    ["an uncheckable allergy", { allergens: ["sesame"] }, (d, r) => inPune(r) && d.veg_type === "veg", "ALLERGEN_UNKNOWN"],
    ["egg for a vegetarian", { diet: "veg" }, (d, r) => inPune(r) && d.veg_type === "egg", "DIET_CONFLICT"],
    ["non-Jain food for a Jain", { diet: "jain" }, (d, r) => inPune(r) && d.veg_type === "veg" && !d.jain_friendly, "DIET_CONFLICT"],
    ["meat for an eggetarian", { diet: "eggetarian" }, (d, r) => inPune(r) && d.veg_type === "nonveg", "DIET_CONFLICT"],
    ["a closed restaurant", { diet: "nonveg" }, (_d, r) => r.city === "Pune" && !r.is_open, "RESTAURANT_CLOSED"],
    ["another city", { diet: "nonveg" }, (_d, r) => r.city === "Delhi" && r.is_open, "OUT_OF_AREA"],
  ])("refuses %s", async (_name, profile, test, code) => {
    const u = await user(profile);
    expect(codeOf(await u.add(pick(test).id))).toEqual([409, code]);
    expect((await u.cart()).items).toEqual([]);
  });

  it("applies allergens given for this order to later dishes too", async () => {
    const u = await user({ diet: "nonveg" });
    const safe = pick((d, r) => inPune(r) && !d.allergens.includes("peanut")
      && dishes.some((o) => o.restaurant_id === d.restaurant_id && o.allergens.includes("peanut")));
    const peanut = pick((d) => d.restaurant_id === safe.restaurant_id && d.allergens.includes("peanut"));
    await u.add(safe.id, { exclude_allergens: ["peanuts"] }).expect(200);
    expect(codeOf(await u.add(peanut.id))).toEqual([409, "ALLERGEN_CONFLICT"]);
  });

  it("rejects unknown dishes and impossible quantities", async () => {
    const u = await user();
    expect(codeOf(await u.add("D9999"))).toEqual([404, "DISH_NOT_FOUND"]);
    expect(codeOf(await u.add(cheap.id, { quantity: -1 }))).toEqual([400, "INVALID_INPUT"]);
    await u.add(cheap.id, { quantity: 50 }).expect(200);
    expect(codeOf(await u.add(cheap.id))).toEqual([409, "TOO_MANY"]);
  });
});

describe("placing an order", () => {
  it("previews, places once, copies prices and empties the cart", async () => {
    const u = await user({ address: "12 MG Road" });
    await u.add(cheap.id, { quantity: 2 });
    const preview = (await u.preview().expect(200)).body;
    expect(preview).toMatchObject({ needs_second_confirmation: false, deliver_to: "12 MG Road, Pune", warnings: [] });
    const res = await u.place(preview.confirmation_id).expect(201);
    expect(res.body.order).toMatchObject({
      status: "PLACED", total: cheap.price * 2, can_cancel: true,
      items: [{ dish_id: cheap.id, name: cheap.name, unit_price: cheap.price, quantity: 2 }],
    });
    expect((await u.cart()).items).toEqual([]);
  });

  it("refuses an empty cart, and a made-up or missing id", async () => {
    const u = await user();
    expect(codeOf(await u.preview())).toEqual([409, "CART_EMPTY"]);
    await u.add(cheap.id);
    expect(codeOf(await u.place("yes"))).toEqual([409, "CONFIRMATION_INVALID"]);
    expect(codeOf(await u.call("post", "/api/orders", {}))).toEqual([400, "INVALID_INPUT"]);
    expect(await u.orders()).toEqual([]);
  });

  it("refuses to use an id twice, even with the same food back in the cart", async () => {
    const u = await user();
    await u.add(cheap.id);
    const { confirmation_id } = (await u.preview()).body;
    await u.place(confirmation_id).expect(201);
    await u.add(cheap.id);
    expect(codeOf(await u.place(confirmation_id))).toEqual([409, "CONFIRMATION_USED"]);
    expect(await u.orders()).toHaveLength(1);
  });

  it("creates one order when the same id is sent five times at once", async () => {
    const u = await user();
    await u.add(cheap.id);
    const { confirmation_id } = (await u.preview()).body;
    const results = await Promise.all([1, 2, 3, 4, 5].map(() => u.place(confirmation_id)));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409]);
    expect(await u.orders()).toHaveLength(1);
  });

  it("refuses an expired id", async () => {
    const u = await user();
    await u.add(cheap.id);
    const { confirmation_id } = (await u.preview()).body;
    await db.query("UPDATE confirmations SET expires_at = now() - interval '1 second' WHERE id = $1", [confirmation_id]);
    expect(codeOf(await u.place(confirmation_id))).toEqual([409, "CONFIRMATION_EXPIRED"]);
  });

  it("refuses another user's id", async () => {
    const [a, b] = [await user(), await user()];
    await a.add(cheap.id);
    await b.add(cheap.id);
    const { confirmation_id } = (await a.preview()).body;
    expect(codeOf(await b.place(confirmation_id))).toEqual([409, "CONFIRMATION_INVALID"]);
    await a.place(confirmation_id).expect(201);
  });

  it("refuses an id replaced by a newer preview", async () => {
    const u = await user();
    await u.add(cheap.id);
    const old = (await u.preview()).body.confirmation_id;
    await u.preview();
    expect(codeOf(await u.place(old))).toEqual([409, "CONFIRMATION_INVALID"]);
  });

  it("refuses an id if the cart or address changed after the preview", async () => {
    const u = await user({ address: "12 MG Road" });
    await u.add(cheap.id);
    const first = (await u.preview()).body.confirmation_id;
    await u.add(cheap.id);
    expect(codeOf(await u.place(first))).toEqual([409, "CART_CHANGED"]);
    const second = (await u.preview()).body.confirmation_id;
    await u.call("put", "/api/profile", { diet: "veg", allergens: [], city: "Pune", address: "221B Baker Street" }).expect(200);
    expect(codeOf(await u.place(second))).toEqual([409, "CART_CHANGED"]);
  });

  it("re-checks safety when placing: a new allergy or a closed kitchen stops the order", async () => {
    const dairy = pick((d, r) => inPune(r) && d.veg_type === "veg" && d.allergens.includes("dairy"));
    const u = await user();
    await u.add(dairy.id);
    const { confirmation_id } = (await u.preview()).body;
    await u.call("put", "/api/profile", { diet: "veg", allergens: ["milk"], city: "Pune" }).expect(200);
    expect(codeOf(await u.place(confirmation_id))).toEqual([409, "ALLERGEN_CONFLICT"]);
    expect((await u.cart()).problems[0].code).toBe("ALLERGEN_CONFLICT");

    const v = await user();
    await v.add(cheap.id);
    const preview = (await v.preview()).body;
    await db.query("UPDATE restaurants SET is_open = false WHERE id = $1", [cheap.restaurant_id]);
    try {
      expect(codeOf(await v.place(preview.confirmation_id))).toEqual([409, "RESTAURANT_CLOSED"]);
    } finally {
      await db.query("UPDATE restaurants SET is_open = true WHERE id = $1", [cheap.restaurant_id]);
    }
    expect(await v.orders()).toEqual([]);
  });
});

describe("budget rules", () => {
  it("blocks a preview above the limit the user stated, and allows exactly the limit", async () => {
    const u = await user();
    await u.add(cheap.id);
    expect(codeOf(await u.preview({ max_total: cheap.price - 1 }))).toEqual([409, "OVER_LIMIT"]);
    await u.preview({ max_total: cheap.price }).expect(200);
  });

  it.each([
    ["above ₹2,000 (sample intent 5)", 400, Math.floor(2000 / cheap.price) + 1, 2],
    ["above the profile budget only", cheap.price, 2, 1],
  ])("asks a second time for an order %s", async (_name, defaultBudget, quantity, reasons) => {
    const u = await user({ defaultBudget });
    await u.add(cheap.id, { quantity });
    const preview = (await u.preview().expect(200)).body;
    expect([preview.needs_second_confirmation, preview.warnings.length]).toEqual([true, reasons]);

    const asked = await u.place(preview.confirmation_id).expect(202);
    expect(asked.body.status).toBe("needs_second_confirmation");
    expect(await u.orders()).toEqual([]);
    expect(codeOf(await u.place(preview.confirmation_id))).toEqual([409, "CONFIRMATION_INVALID"]);
    await u.place(asked.body.confirmation_id).expect(201);
    expect(await u.orders()).toHaveLength(1);
  });

  it("asks only once at exactly the budget", async () => {
    const u = await user({ defaultBudget: cheap.price });
    await u.add(cheap.id);
    expect((await u.preview()).body.needs_second_confirmation).toBe(false);
  });
});

describe("after ordering", () => {
  const ordered = async () => {
    const u = await user();
    await u.add(cheap.id);
    const { body } = await u.place((await u.preview()).body.confirmation_id);
    return { u, id: body.order.order_id as string };
  };
  const age = (id: string, minutes: number) =>
    db.query("UPDATE orders SET placed_at = placed_at - make_interval(mins => $2) WHERE id = $1", [id, minutes]);

  it("moves through the stages as time passes", async () => {
    const { u, id } = await ordered();
    await age(id, 5);
    expect((await u.call("get", `/api/orders/${id}`)).body.status).toBe("PREPARING");
    await age(id, 500);
    expect((await u.call("get", `/api/orders/${id}`)).body.status).toBe("DELIVERED");
  });

  it("cancels early, but not twice and not once cooking has started", async () => {
    const early = await ordered();
    expect((await early.u.call("post", `/api/orders/${early.id}/cancel`).expect(200)).body.status).toBe("CANCELLED");
    expect(codeOf(await early.u.call("post", `/api/orders/${early.id}/cancel`))).toEqual([409, "CANNOT_CANCEL"]);
    const late = await ordered();
    await age(late.id, 3);
    expect(codeOf(await late.u.call("post", `/api/orders/${late.id}/cancel`))).toEqual([409, "CANNOT_CANCEL"]);
  });

  it("hides one user's cart and orders from another", async () => {
    const a = await ordered();
    await a.u.add(cheap.id);
    const b = await user();
    expect(codeOf(await b.call("get", `/api/orders/${a.id}`))).toEqual([404, "ORDER_NOT_FOUND"]);
    expect(codeOf(await b.call("post", `/api/orders/${a.id}/cancel`))).toEqual([404, "ORDER_NOT_FOUND"]);
    expect(await b.orders()).toEqual([]);
    expect((await b.cart()).items).toEqual([]);
    expect((await a.u.call("get", `/api/orders/${a.id}`)).body.status).toBe("PLACED");
  });
});

describe("usual order", () => {
  type User = Awaited<ReturnType<typeof user>>;
  const order = async (u: User, dish_id: string, quantity = 1) => {
    await u.add(dish_id, { quantity, replace_cart: true }).expect(200);
    return (await u.place((await u.preview()).body.confirmation_id).expect(201)).body.order.order_id as string;
  };
  const usual = async (u: User) => (await u.call("get", "/api/usual").expect(200)).body;

  it("is the most repeated basket, not the latest one", async () => {
    const u = await user({ defaultBudget: 5000 });
    expect(await usual(u)).toBeNull();
    await order(u, cheap.id, 2);
    await order(u, cheap.id, 2);
    await order(u, otherKitchen.id);
    expect(await usual(u)).toMatchObject({
      times_ordered: 2,
      items: [{ dish_id: cheap.id, quantity: 2, unit_price: cheap.price }],
      total: cheap.price * 2,
      problems: [],
    });
  });

  it("is the latest order when nothing was repeated, and ignores cancelled ones", async () => {
    const u = await user({ defaultBudget: 5000 });
    await order(u, cheap.id);
    await order(u, sameKitchen.id);
    expect((await usual(u)).items[0].dish_id).toBe(sameKitchen.id);
    const latest = await order(u, otherKitchen.id);
    await u.call("post", `/api/orders/${latest}/cancel`).expect(200);
    expect((await usual(u)).items[0].dish_id).toBe(sameKitchen.id);
  });

  it("reports a dish that no longer suits the user, and the cart refuses it", async () => {
    const nutty = pick((d, r) => inPune(r) && d.veg_type === "veg" && d.allergens.length > 0);
    const u = await user({ defaultBudget: 5000 });
    await order(u, nutty.id);
    await u.call("put", "/api/profile", { diet: "veg", city: "Pune", allergens: [nutty.allergens[0]], defaultBudget: 5000 }).expect(200);
    expect((await usual(u)).problems[0].code).toBe("ALLERGEN_CONFLICT");
    expect(codeOf(await u.add(nutty.id))).toEqual([409, "ALLERGEN_CONFLICT"]);
  });

  it("belongs to one user only, and needs a login", async () => {
    await order(await user({ defaultBudget: 5000 }), cheap.id);
    expect(await usual(await user())).toBeNull();
    await request(app).get("/api/usual").expect(401);
  });
});
