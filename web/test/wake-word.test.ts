import assert from "node:assert/strict";
import { test } from "node:test";
import { afterWakeWord } from "../src/wake-word.ts";

test("wakes for a greeting and the name, also when the name is misheard", () => {
  for (const heard of ["Hello Genie", "hello, genie!", "hey jeannie", "Hi Jini", "ok ginny", "oye genie", "hello johnny", "hello guinea", "hello Janie", "halogen", "hello jeans", "हेलो जिनी", "हैलो जीनी।"]) {
    assert.equal(afterWakeWord(heard), "", heard);
  }
});
test("keeps a request said in the same breath", () => {
  assert.equal(afterWakeWord("Hello Genie, something spicy under 300"), "something spicy under 300");
  assert.equal(afterWakeWord("umm hello genie kuch meetha khana hai"), "kuch meetha khana hai");
  assert.equal(afterWakeWord("हेलो जिनी, कुछ तीखा"), "कुछ तीखा");
});
test("stays asleep for ordinary talk", () => {
  for (const heard of ["", "hello", "genie", "hello general", "Othello genie", "I like the genie", "hello Jennifer", "hi, what is for dinner", "sociology"]) {
    assert.equal(afterWakeWord(heard), null, heard);
  }
});
