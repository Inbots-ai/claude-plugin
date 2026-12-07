import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { isTypeStrippingWarning, run } from "../scripts/dispatch.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));

test("an unknown or missing flow → 2", async () => {
  assert.equal(await run([], "24.13.0"), 2);
  assert.equal(await run(["bogus"], "24.13.0"), 2);
  assert.equal(await run(["toString"], "24.13.0"), 2);
});

test("an old Node → 1, before any flow loads", async () => {
  assert.equal(await run(["connect", "--agent", "ag_1"], "22.12.0"), 1);
});

test("the warning filter drops only type stripping", () => {
  const stripping = Object.assign(new Error("Type Stripping is an experimental feature and might change at any time"), { name: "ExperimentalWarning" });
  const other = Object.assign(new Error("Buffer() is deprecated"), { name: "DeprecationWarning" });
  assert.equal(isTypeStrippingWarning(stripping), true);
  assert.equal(isTypeStrippingWarning(other), false);
});

test("bin/inbots-claude is executable in git, and both launchers run main.mjs", () => {
  const staged = spawnSync("git", ["ls-files", "-s", "bin/inbots-claude"], { cwd: root, encoding: "utf8" }).stdout;
  if (staged !== "") assert.match(staged, /^100755 /);
  assert.match(readFileSync(new URL("../bin/inbots-claude", import.meta.url), "utf8"), /^#!\/usr\/bin\/env node\nimport "\.\.\/scripts\/main\.mjs";/);
  assert.match(readFileSync(new URL("../bin/inbots-claude.cmd", import.meta.url), "utf8"), /^@node "%~dp0\.\.\\scripts\\main\.mjs" %\*/);
});

test("the launcher runs end to end: no flow → usage on stderr, exit 2", () => {
  const result = spawnSync(process.execPath, [fileURLToPath(new URL("../bin/inbots-claude", import.meta.url))], { encoding: "utf8" });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /^Usage: inbots-claude/);
  assert.doesNotMatch(result.stderr, /ExperimentalWarning/);
});
