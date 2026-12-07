import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { main } from "../scripts/connect.ts";
import { READ_ONLY_TOOLS, SETTINGS_PATH, readSettings } from "../scripts/settings-file.ts";
import { assertNoSecrets } from "./support/assert-no-secrets.ts";
import { FAKE_KEY, callsIn } from "./support/fake-cli.ts";
import { everything, runFlow, tempFolder } from "./support/flow.ts";

const ok = { "agent setup": {} };
const tmpOf = (dir: string) => join(dir, SETTINGS_PATH + ".inbots-tmp");

test("connects: the key and id land in the file, and the output never holds the key", async () => {
  const result = await runFlow(main, ["--agent", "ag_1"], { scenario: ok });
  assert.equal(result.code, 0);
  assert.deepEqual(readSettings(result.dir).env, { INBOTS_AGENT_KEY: FAKE_KEY, INBOTS_AGENT_ID: "ag_1" });
  assert.deepEqual(result.out, [
    `Connected ${result.dir} to Inbots agent ag_1.`,
    "This folder isn't in a git repo.",
    "Restart Claude Code in this folder so the Inbots tools load.",
    "Keep one Claude Code session per agent: with two, new mail wakes only one of them.",
  ]);
  assert.deepEqual(callsIn(result.log)[0]?.argv, ["agent", "setup", "--agent", "ag_1", "--new-key"]);
  assertNoSecrets(everything(result), FAKE_KEY);
  assert.ok(!existsSync(tmpOf(result.dir)));
});

test("--allow-tools adds the read-only tools and says so", async () => {
  const result = await runFlow(main, ["--agent", "ag_1", "--allow-tools"], { scenario: ok });
  assert.deepEqual((readSettings(result.dir).permissions as { allow: string[] }).allow, [...READ_ONLY_TOOLS]);
  assert.ok(result.out.includes("Allowed the read-only Inbots tools without asking."));
});

test("an already connected folder is refused before any CLI call", async () => {
  const dir = tempFolder();
  mkdirSync(join(dir, ".claude"));
  writeFileSync(join(dir, SETTINGS_PATH), JSON.stringify({ env: { INBOTS_AGENT_ID: "ag_0", INBOTS_AGENT_KEY: "old" } }));
  const result = await runFlow(main, ["--agent", "ag_1"], { scenario: ok, dir });
  assert.equal(result.code, 1);
  assert.match(result.err[0] ?? "", /already connected to Inbots agent ag_0.*\/inbots:disconnect/);
  assert.equal(callsIn(result.log).length, 0);
});

test("an unreadable settings file is left byte for byte, with no CLI call", async () => {
  const dir = tempFolder();
  mkdirSync(join(dir, ".claude"));
  writeFileSync(join(dir, SETTINGS_PATH), "{ broken");
  const result = await runFlow(main, ["--agent", "ag_1"], { scenario: ok, dir });
  assert.equal(result.code, 1);
  assert.equal(readFileSync(join(dir, SETTINGS_PATH), "utf8"), "{ broken");
  assert.equal(callsIn(result.log).length, 0);
});

test("bad or missing flags → usage and 2", async () => {
  for (const args of [[], ["--agent", "../x"], ["--agent", "ag_1", "--bogus"]]) {
    const result = await runFlow(main, args, { scenario: ok });
    assert.equal(result.code, 2);
    assert.match(result.err.at(-1) ?? "", /^Usage: inbots-claude connect/);
    assert.equal(callsIn(result.log).length, 0);
  }
});

test("setup fails: its code comes through, nothing changes, and the old key isn't promised", async () => {
  const dir = tempFolder();
  mkdirSync(join(dir, ".claude"));
  writeFileSync(join(dir, SETTINGS_PATH), JSON.stringify({ model: "opus" }));
  const result = await runFlow(main, ["--agent", "ag_1"], {
    dir,
    scenario: { "agent setup": { code: 1, stderr: "key_outcome_unknown: Its old key may have stopped working.\n" } },
  });
  assert.equal(result.code, 1);
  assert.deepEqual(result.err, ["Nothing changed in this folder."]);
  assert.doesNotMatch(result.err.join("\n"), /still works/);
  assert.deepEqual(readSettings(dir), { model: "opus" });
  assert.ok(!existsSync(tmpOf(dir)));
});

test("setup succeeds but hands over no key → 1, file unchanged", async () => {
  const twoLines = await runFlow(main, ["--agent", "ag_1"], { cliPath: join(import.meta.dirname, "support", "no-key-cli.mjs") });
  assert.equal(twoLines.code, 1);
  assert.match(twoLines.err[0] ?? "", /didn't hand it over/);
  assert.deepEqual(readSettings(twoLines.dir), {});
});

test("a missing CLI → the reinstall line, 1, nothing written", async () => {
  const result = await runFlow(main, ["--agent", "ag_1"], { cliPath: join(tempFolder(), "missing.js") });
  assert.equal(result.code, 1);
  assert.deepEqual(result.err, ["The plugin's Inbots CLI isn't installed. Reinstall the Inbots plugin."]);
  assert.deepEqual(readSettings(result.dir), {});
});

test("a key set outside the folder → a warning, then it connects", async () => {
  const result = await runFlow(main, ["--agent", "ag_1"], { scenario: ok, env: { INBOTS_AGENT_KEY: "user-level" } });
  assert.equal(result.code, 0);
  assert.match(result.out[0] ?? "", /INBOTS_AGENT_KEY is also set outside this folder/);
  assertNoSecrets(everything(result), "user-level");
});
