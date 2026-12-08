import assert from "node:assert/strict";
import { test } from "node:test";
import { assertNoSecrets } from "./support/assert-no-secrets.ts";

const SECRET = "ink_FAKE_9f2k7q";

test("passes when no text holds the secret", () => {
  assertNoSecrets(["", "connected research-bot", "ink_FAKE"], SECRET);
});

test("fails naming the text's index, and the message doesn't repeat the secret", () => {
  assert.throws(
    () => assertNoSecrets(["ok", `key=${SECRET}`], SECRET),
    (error: Error) => error.message.includes("#1") && !error.message.includes(SECRET),
  );
});

test("an empty secret is a mistake in the test, not a pass", () => {
  assert.throws(() => assertNoSecrets(["anything"], ""), /empty secret/);
});
