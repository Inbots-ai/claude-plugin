import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { main } from "../scripts/mcp-headers.ts";
import { assertNoSecrets } from "./support/assert-no-secrets.ts";
import { runFlow, tempFolder } from "./support/flow.ts";

const KEY = "test-key-0123456789";
const MAIN = fileURLToPath(new URL("../scripts/main.mjs", import.meta.url));

function folder(settings?: string): string {
  const dir = tempFolder();
  if (settings !== undefined) {
    mkdirSync(join(dir, ".claude"));
    writeFileSync(join(dir, ".claude", "settings.local.json"), settings);
  }
  return dir;
}

async function headers(dir: string | undefined) {
  const result = await runFlow(main, dir === undefined ? [] : [dir]);
  assert.equal(result.code, 0);
  assert.deepEqual(result.err, []);
  assert.equal(result.out.length, 1);
  return JSON.parse(result.out[0]!);
}

test("the folder's key → its Authorization header", async () => {
  const dir = folder(JSON.stringify({ model: "x", env: { INBOTS_AGENT_KEY: KEY, INBOTS_AGENT_ID: "ag_1" } }));
  assert.deepEqual(await headers(dir), { Authorization: `Bearer ${KEY}` });
});

test("no usable key → {} so the static header applies, and still exit 0", async () => {
  assert.deepEqual(await headers(undefined), {});
  assert.deepEqual(await headers(""), {});
  assert.deepEqual(await headers(folder()), {});
  assert.deepEqual(await headers(folder("{ not json")), {});
  assert.deepEqual(await headers(folder("[]")), {});
  assert.deepEqual(await headers(folder(JSON.stringify({ env: "x" }))), {});
  assert.deepEqual(await headers(folder(JSON.stringify({ env: { INBOTS_AGENT_KEY: "" } }))), {});
  assert.deepEqual(await headers(folder(JSON.stringify({ env: { INBOTS_AGENT_KEY: 42 } }))), {});
  assert.deepEqual(await headers(join(tempFolder(), "missing")), {});
});

test("main.mjs end to end: one JSON line on stdout, nothing on stderr, no key anywhere else", () => {
  const dir = folder(JSON.stringify({ env: { INBOTS_AGENT_KEY: KEY } }));
  const result = spawnSync(process.execPath, [MAIN, "mcp-headers", dir], { encoding: "utf8", cwd: tempFolder() });
  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");
  assert.deepEqual(JSON.parse(result.stdout), { Authorization: `Bearer ${KEY}` });
  assertNoSecrets([result.stderr], KEY);
});
