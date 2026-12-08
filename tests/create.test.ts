import assert from "node:assert/strict";
import { test } from "node:test";
import { main } from "../scripts/create.ts";
import { cliVersion } from "../scripts/run-cli.ts";
import { readSettings } from "../scripts/settings-file.ts";
import { assertNoSecrets } from "./support/assert-no-secrets.ts";
import { FAKE_KEY, callsIn } from "./support/fake-cli.ts";
import { everything, runFlow } from "./support/flow.ts";
import { HAND_RUN } from "./support/listen-status.ts";

const created = { stdout: { agent: { id: "ag_9", username: "scout", description: null, workspace: "ws_1" }, apiKey: FAKE_KEY } };
const args = ["--name", "scout", "--workspace", "ws_1"];

test("creates, connects, sets up, and never prints the key", async () => {
  const result = await runFlow(main, [...args, "--description", "Finds things"], {
    scenario: { "agent create": created, "agent setup": {} },
  });
  assert.equal(result.code, 0);
  assert.deepEqual(readSettings(result.dir).env, { INBOTS_AGENT_KEY: FAKE_KEY, INBOTS_AGENT_ID: "ag_9" });
  assert.equal(result.out[0], `Created Inbots agent scout (ag_9) and connected ${result.dir} to it.`);
  const calls = callsIn(result.log).map((call) => call.argv);
  assert.deepEqual(calls, [
    ["agent", "create", "--name", "scout", "--workspace", "ws_1", "--description", "Finds things", "--json"],
    ["agent", "setup", "--agent", "ag_9"],
    ["listen", "status", "--json"],
  ]);
  assertNoSecrets(everything(result), FAKE_KEY);
});

test("create fails → its code, nothing written", async () => {
  const result = await runFlow(main, args, { scenario: { "agent create": { code: 1, stderr: "nope\n" } } });
  assert.equal(result.code, 1);
  assert.deepEqual(result.err, ["nope", "Nothing was created."]);
  assert.deepEqual(readSettings(result.dir), {});
});

test("an unreadable answer → the dashboard hint, nothing written", async () => {
  const result = await runFlow(main, args, { scenario: { "agent create": { stdout: "not json\n" } } });
  assert.equal(result.code, 1);
  assert.match(result.err[0] ?? "", /couldn't be read\. Check the dashboard/);
  assert.deepEqual(readSettings(result.dir), {});
});

test("setup after create fails → the folder is connected, the hint is printed, 0", async () => {
  const result = await runFlow(main, args, { scenario: { "agent create": created, "agent setup": { code: 1 } } });
  assert.equal(result.code, 0);
  assert.equal(readSettings(result.dir).env && (readSettings(result.dir).env as Record<string, string>).INBOTS_AGENT_ID, "ag_9");
  assert.equal(result.out.at(-1), `This machine isn't set up for scout yet. In a terminal run: npx @inbots/cli@${cliVersion()} agent setup --agent ag_9`);
  assertNoSecrets(everything(result), FAKE_KEY);
});

test("missing --name or --workspace → 2, no CLI call", async () => {
  for (const bad of [["--name", "scout"], ["--workspace", "ws_1"]]) {
    const result = await runFlow(main, bad, { scenario: { "agent create": created } });
    assert.equal(result.code, 2);
    assert.equal(callsIn(result.log).length, 0);
  }
});

test("setup after create: its hand-run stderr is dropped", async () => {
  const result = await runFlow(main, args, { scenario: { "agent create": created, "agent setup": { stderr: HAND_RUN } } });
  assert.equal(result.code, 0);
  const all = everything(result).join("\n");
  for (const line of ["Copy this new key", "inbots listen", "MCP settings"]) assert.ok(!all.includes(line), line);
  assertNoSecrets(everything(result), FAKE_KEY);
});
