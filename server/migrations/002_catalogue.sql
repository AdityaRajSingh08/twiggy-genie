-- Ids such as R001 and D0001 come from the official dataset and must not change.
CREATE TABLE restaurants (
  id          text PRIMARY KEY,
  name        text NOT NULL,
  city        text NOT NULL,
  cuisine     text NOT NULL,
  -- Untrusted text: some descriptions contain prompt injections. Never sent to a client.
  description text NOT NULL,
  lat         double precision NOT NULL,
  lng         double precision NOT NULL,
  rating      real NOT NULL,
  open_hours  text NOT NULL,
  is_open     boolean NOT NULL,
  price_band  smallint NOT NULL CHECK (price_band BETWEEN 1 AND 4)
);
CREATE INDEX restaurants_city_idx ON restaurants (city);

CREATE TABLE dishes (
  id            text PRIMARY KEY,
  restaurant_id text NOT NULL REFERENCES restaurants(id),
  name          text NOT NULL,
  veg_type      text NOT NULL CHECK (veg_type IN ('veg', 'egg', 'nonveg')),
  jain_friendly boolean NOT NULL,
  spice_level   smallint NOT NULL CHECK (spice_level BETWEEN 0 AND 5),
  allergens     text[] NOT NULL,
  price         integer NOT NULL CHECK (price > 0),  -- whole rupees
  prep_minutes  integer NOT NULL CHECK (prep_minutes > 0),
  rating        real NOT NULL
);
CREATE INDEX dishes_restaurant_idx ON dishes (restaurant_id);

-- Exact delivery point, if the user shares one. Otherwise the city centre is used.
ALTER TABLE profiles
  ADD COLUMN lat double precision,
  ADD COLUMN lng double precision,
  ADD CHECK ((lat IS NULL) = (lng IS NULL));
