import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { isTypeStrippingWarning, run } from "../scripts/dispatch.mjs";

test("an unknown or missing flow → 2", async () => {
  assert.equal(await run([], "24.13.0"), 2);
  assert.equal(await run(["bogus"], "24.13.0"), 2);
  assert.equal(await run(["toString"], "24.13.0"), 2);
});

test("an old Node → 1, before any flow loads", async () => {
  assert.equal(await run(["connect", "--agent", "ag_1"], "22.12.0"), 1);
});

test("mcp-headers on an old Node: {} and exit 0, so the static header applies", async () => {
  const written: string[] = [];
  const write = process.stdout.write;
  process.stdout.write = ((chunk: string) => (written.push(chunk), true)) as typeof process.stdout.write;
  try {
    assert.equal(await run(["mcp-headers", "/nowhere"], "22.12.0"), 0);
  } finally {
    process.stdout.write = write;
  }
  assert.deepEqual(written, ["{}\n"]);
});

test("the warning filter drops only type stripping", () => {
  const stripping = Object.assign(new Error("Type Stripping is an experimental feature and might change at any time"), { name: "ExperimentalWarning" });
  const other = Object.assign(new Error("Buffer() is deprecated"), { name: "DeprecationWarning" });
  assert.equal(isTypeStrippingWarning(stripping), true);
  assert.equal(isTypeStrippingWarning(other), false);
});

test("main.mjs runs end to end: no flow → usage on stderr, exit 2", () => {
  const result = spawnSync(process.execPath, [fileURLToPath(new URL("../scripts/main.mjs", import.meta.url))], { encoding: "utf8" });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /^Usage: main\.mjs/);
  assert.doesNotMatch(result.stderr, /ExperimentalWarning/);
});
