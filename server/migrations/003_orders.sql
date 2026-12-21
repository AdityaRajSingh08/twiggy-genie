-- One cart per user. All items come from one restaurant.
CREATE TABLE carts (
  user_id           uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  -- Allergens to avoid for this order only, on top of the profile.
  exclude_allergens text[] NOT NULL DEFAULT '{}'
);
CREATE TABLE cart_items (
  user_id  uuid NOT NULL REFERENCES carts(user_id) ON DELETE CASCADE,
  dish_id  text NOT NULL REFERENCES dishes(id),
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 50),
  added_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (user_id, dish_id)
);

CREATE TABLE orders (
  id             text PRIMARY KEY,
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id  text NOT NULL REFERENCES restaurants(id),
  total          integer NOT NULL CHECK (total > 0),
  deliver_to     text NOT NULL,
  prep_minutes   integer NOT NULL,
  travel_minutes integer NOT NULL,
  placed_at      timestamptz NOT NULL DEFAULT now(),
  cancelled_at   timestamptz
);
CREATE INDEX orders_user_idx ON orders (user_id, placed_at DESC);

-- Names and prices are copied, so an old order never changes when a menu does.
CREATE TABLE order_items (
  order_id   text NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  dish_id    text NOT NULL REFERENCES dishes(id),
  name       text NOT NULL,
  unit_price integer NOT NULL,
  quantity   integer NOT NULL,
  PRIMARY KEY (order_id, dish_id)
);

-- Permission to place one exact order, once, for a short time.
CREATE TABLE confirmations (
  id          text PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  fingerprint text NOT NULL,     -- hash of everything the user was shown
  asks_left   integer NOT NULL,  -- how many more times the user must be asked
  expires_at  timestamptz NOT NULL,
  order_id    text UNIQUE REFERENCES orders(id) ON DELETE CASCADE  -- set once used
);
CREATE INDEX confirmations_user_idx ON confirmations (user_id);
