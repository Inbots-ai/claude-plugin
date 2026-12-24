import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { clearWaiterError, readWaiterError, waiterErrorPath, writeWaiterError } from "../scripts/waiter-errors.ts";

const dataDir = () => mkdtempSync(join(tmpdir(), "inbots-errors-"));
const AT = new Date("2026-12-07T03:00:00.000Z");

test("write then read round-trips, as one line, with no tmp left", () => {
  const d = dataDir();
  writeWaiterError(d, "a1", "Inbots refused the key (401).", AT);
  assert.equal(readFileSync(waiterErrorPath(d, "a1")!, "utf8"), "2026-12-07T03:00:00.000Z Inbots refused the key (401).\n");
  assert.deepEqual(readWaiterError(d, "a1"), { at: "2026-12-07T03:00:00.000Z", headline: "Inbots refused the key (401)." });
  assert.deepEqual(readdirSync(join(d, "waiter-errors")), ["a1.txt"]);
});

test("newlines are flattened and the headline is cut to 200 characters", () => {
  const d = dataDir();
  writeWaiterError(d, "a1", "one\ntwo\r\n  three", AT);
  assert.equal(readWaiterError(d, "a1")?.headline, "one two three");
  writeWaiterError(d, "a1", "x".repeat(500), AT);
  assert.equal(readWaiterError(d, "a1")?.headline.length, 200);
});

test("missing or malformed: undefined, never a throw", () => {
  const d = dataDir();
  assert.equal(readWaiterError(d, "a1"), undefined);
  mkdirSync(join(d, "waiter-errors"));
  writeFileSync(join(d, "waiter-errors", "a1.txt"), "not a timestamp\n");
  assert.equal(readWaiterError(d, "a1"), undefined);
});

test("a bad agent id: no path, nothing read or written", () => {
  const d = dataDir();
  assert.equal(waiterErrorPath(d, "../x"), undefined);
  writeWaiterError(d, "../x", "boom", AT);
  assert.equal(readWaiterError(d, "../x"), undefined);
  assert.deepEqual(readdirSync(d), []);
});

test("clear is safe when there's nothing to clear", () => {
  const d = dataDir();
  clearWaiterError(d, "a1");
  writeWaiterError(d, "a1", "boom", AT);
  clearWaiterError(d, "a1");
  assert.equal(readWaiterError(d, "a1"), undefined);
});

test("write and clear never throw when the folder can't be used", () => {
  const d = dataDir();
  writeFileSync(join(d, "waiter-errors"), "a file where the folder should be"); // works for root and on Windows too
  writeWaiterError(d, "a1", "boom", AT);
  clearWaiterError(d, "a1");
  assert.equal(readWaiterError(d, "a1"), undefined);
});
