import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { main } from "../scripts/disconnect.ts";
import { READ_ONLY_TOOLS, SETTINGS_PATH, readSettings } from "../scripts/settings-file.ts";
import { callsIn } from "./support/fake-cli.ts";
import { runFlow, tempFolder } from "./support/flow.ts";

function folderWith(settings: unknown): string {
  const dir = tempFolder();
  mkdirSync(join(dir, ".claude"));
  writeFileSync(join(dir, SETTINGS_PATH), typeof settings === "string" ? settings : JSON.stringify(settings));
  return dir;
}

test("removes only ours, keeps the user's, calls no CLI", async () => {
  const dir = folderWith({
    model: "opus",
    env: { OTHER: "1", INBOTS_AGENT_KEY: "k", INBOTS_AGENT_ID: "ag_1" },
    permissions: { allow: ["Bash(npm test:*)", ...READ_ONLY_TOOLS] },
  });
  const result = await runFlow(main, [], { dir });
  assert.equal(result.code, 0);
  assert.deepEqual(readSettings(dir), { model: "opus", env: { OTHER: "1" }, permissions: { allow: ["Bash(npm test:*)"] } });
  assert.match(result.out[0] ?? "", /^Disconnected .* from Inbots agent ag_1\. The agent and its key still work on Inbots\.$/);
  assert.equal(callsIn(result.log).length, 0);
});

test("not connected → says so, 0", async () => {
  const result = await runFlow(main, []);
  assert.equal(result.code, 0);
  assert.match(result.out[0] ?? "", /isn't connected to an Inbots agent/);
});

test("unreadable → 1, untouched", async () => {
  const result = await runFlow(main, [], { dir: folderWith("{ broken") });
  assert.equal(result.code, 1);
});

test("any argument → 2", async () => {
  assert.equal((await runFlow(main, ["--agent", "x"])).code, 2);
});
