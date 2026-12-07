import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  READ_ONLY_TOOLS,
  SETTINGS_PATH,
  SettingsUnreadable,
  agentIdIn,
  clearAgent,
  commitSettings,
  discardSettings,
  readSettings,
  setAgent,
  stageSettings,
} from "../scripts/settings-file.ts";

const KEY = "ink_FAKE_9f2k7q";
const posix = process.platform !== "win32";

function folder(content?: string): string {
  const dir = mkdtempSync(join(tmpdir(), "inbots-settings-"));
  if (content !== undefined) {
    mkdirSync(join(dir, ".claude"));
    writeFileSync(join(dir, SETTINGS_PATH), content);
  }
  return dir;
}

const userSettings = {
  model: "opus",
  env: { OTHER: "1" },
  permissions: { allow: ["Bash(npm test:*)"], deny: ["Read(.env)"] },
};

test("a missing file reads as {}", () => {
  assert.deepEqual(readSettings(folder()), {});
});

test("broken JSON throws and the file is left byte for byte", () => {
  const dir = folder('{"env": {"INBOTS_AGENT_KEY": "x",');
  const before = readFileSync(join(dir, SETTINGS_PATH));
  assert.throws(() => readSettings(dir), SettingsUnreadable);
  assert.deepEqual(readFileSync(join(dir, SETTINGS_PATH)), before);
});

test("a JSON array or null is unreadable too, and the error doesn't repeat the content", () => {
  for (const content of ["[]", "null"]) {
    assert.throws(() => readSettings(folder(content)), (error: Error) => {
      assert.ok(error instanceof SettingsUnreadable);
      assert.doesNotMatch(error.message, /\[\]|null/);
      return true;
    });
  }
});

test("setAgent keeps everything of the user's and leaves its input alone", () => {
  const input = structuredClone(userSettings);
  const next = setAgent(input, "ag_1", KEY, false);
  assert.deepEqual(next, { ...userSettings, env: { OTHER: "1", INBOTS_AGENT_KEY: KEY, INBOTS_AGENT_ID: "ag_1" } });
  assert.deepEqual(input, userSettings);
  assert.equal(agentIdIn(next), "ag_1");
  assert.equal(agentIdIn(userSettings), undefined);
});

test("allowTools adds exactly the read-only tools, once", () => {
  const once = setAgent(userSettings, "ag_1", KEY, true);
  const twice = setAgent(once, "ag_1", KEY, true);
  const allow = (twice.permissions as { allow: string[] }).allow;
  assert.deepEqual(allow, ["Bash(npm test:*)", ...READ_ONLY_TOOLS]);
  assert.equal(READ_ONLY_TOOLS.length, 10);
  assert.ok(READ_ONLY_TOOLS.every((tool) => tool.startsWith("mcp__plugin_inbots_inbots__")));
});

test("clearAgent removes only ours and prunes only what it emptied", () => {
  assert.deepEqual(clearAgent(setAgent(userSettings, "ag_1", KEY, true)), userSettings);
  assert.deepEqual(clearAgent(setAgent({}, "ag_1", KEY, true)), {});
  const userEmpty = { env: {}, permissions: { allow: [] } };
  assert.deepEqual(clearAgent(userEmpty), { permissions: { allow: [] } });
});

test("stage writes beside the file and commit replaces it, leaving no tmp", () => {
  const dir = folder(JSON.stringify(userSettings));
  const next = setAgent(readSettings(dir), "ag_1", KEY, false);
  stageSettings(dir, next);
  assert.deepEqual(readSettings(dir), userSettings);
  commitSettings(dir);
  assert.deepEqual(readSettings(dir), next);
  assert.ok(!existsSync(join(dir, SETTINGS_PATH + ".inbots-tmp")));
  assert.ok(readFileSync(join(dir, SETTINGS_PATH), "utf8").endsWith("}\n"));
});

test("stage creates .claude when it's missing, and discard is safe with no tmp", () => {
  const dir = folder();
  discardSettings(dir);
  stageSettings(dir, { a: 1 });
  discardSettings(dir);
  assert.ok(!existsSync(join(dir, SETTINGS_PATH + ".inbots-tmp")));
  assert.ok(!existsSync(join(dir, SETTINGS_PATH)));
});

test("the tmp and the final file are 0600, even over a leftover tmp at 0644", { skip: !posix }, () => {
  const dir = folder(JSON.stringify(userSettings));
  const tmp = join(dir, SETTINGS_PATH + ".inbots-tmp");
  writeFileSync(tmp, "old", { mode: 0o644 });
  stageSettings(dir, setAgent(userSettings, "ag_1", KEY, false));
  assert.equal(statSync(tmp).mode & 0o777, 0o600);
  commitSettings(dir);
  assert.equal(statSync(join(dir, SETTINGS_PATH)).mode & 0o777, 0o600);
});
