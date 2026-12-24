import assert from "node:assert/strict";
import { test } from "node:test";
import { locate } from "../src/places.ts";

test("inside a served city, keeps the exact location", () => {
  const gurugram = { lat: 28.4595, lng: 77.0266 };
  assert.deepEqual([locate(gurugram).city, locate(gurugram).location], ["Delhi", gurugram]);
  assert.equal(locate({ lat: 12.9352, lng: 77.6245 }).city, "Bengaluru");
});
test("in Punjab, names the place, says there are no restaurants and picks the closest city", () => {
  const found = locate({ lat: 30.91, lng: 75.85 });
  assert.equal(found.city, "Delhi");
  assert.equal(found.location, null); // The server would refuse a location 280 km from the city.
  assert.match(found.note, /near Ludhiana, Punjab.*no restaurants there yet.*Delhi/);
});
test("far from every place on the list, does not guess a name", () => {
  assert.match(locate({ lat: 51.5, lng: -0.12 }).note, /outside our cities/);
});
