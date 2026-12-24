import assert from "node:assert/strict";
import { test } from "node:test";
import { pauseDetector } from "../src/pause.ts";

/** Plays loudness values, 50 a second, and returns the state at the end and when listening ended. */
function play(...parts: [seconds: number, loudness: number][]) {
  const detect = pauseDetector(0);
  let now = 0;
  for (const [seconds, loudness] of parts) {
    for (let i = 0; i < seconds * 50; i++) {
      const state = detect(loudness, (now += 20));
      if (state !== "listening") return { state, at: now / 1000 };
    }
  }
  return { state: "listening", at: now / 1000 };
}
const QUIET = 0.003;
const TALK = 0.08;

test("a pause to think does not end the recording", () => {
  assert.equal(play([1, QUIET], [1, TALK], [1.6, QUIET], [2, TALK], [1.5, QUIET]).state, "listening");
});
test("two quiet seconds after talking end it", () => {
  const { state, at } = play([1, QUIET], [2, TALK], [5, QUIET]);
  assert.equal(state, "finished");
  assert.ok(at > 4.9 && at < 5.2, `ended at ${at}`);
});
test("silence, or a single knock, is not speech", () => {
  assert.equal(play([10, QUIET]).state, "nothing said");
  assert.equal(play([2, QUIET], [0.04, 0.5], [10, QUIET]).state, "nothing said");
});
test("a steady fan does not keep it open", () => {
  assert.equal(play([3, 0.011], [2, TALK], [4, 0.011]).state, "finished");
});
