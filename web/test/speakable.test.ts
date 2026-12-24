import assert from "node:assert/strict";
import { test } from "node:test";
import { sentencesOf, speakable } from "../src/speakable.ts";

test("prices become words, and formatting and order ids are left out", () => {
  assert.equal(speakable("**Order placed!** Your dosa (Order ID: ord_1a2b3c) costs ₹1,272."), "Order placed! Your dosa costs 1272 rupees.");
  assert.equal(speakable("यह ₹272 का है।"), "यह 272 रुपये का है।");
});

test("lists are read as sentences", () => {
  assert.deepEqual(sentencesOf("I found:\n- Masala Dosa: ₹120\n- Idli: ₹80\n\nShall I order?"), [
    "I found: Masala Dosa: 120 rupees.", "Idli: 80 rupees.", "Shall I order?",
  ]);
});
