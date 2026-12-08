import assert from "node:assert/strict";
import { test } from "node:test";
import { BAD_ID } from "../scripts/agent-state.ts";
import { CLI_MISSING, cliVersion } from "../scripts/run-cli.ts";
import { main } from "../scripts/status.ts";
import { writeWaiterError } from "../scripts/waiter-errors.ts";
import { running, stopped } from "./support/listen-status.ts";
import { assertNoSecrets } from "./support/assert-no-secrets.ts";
import { FAKE_KEY, callsIn } from "./support/fake-cli.ts";
import { everything, runFlow, tempFolder } from "./support/flow.ts";

const connected = { INBOTS_AGENT_ID: "ag_1", INBOTS_AGENT_KEY: FAKE_KEY };
const CANT = "Waiter:    errors can't be read here; they show at the next session start";

test("not connected → says so, 0", async () => {
  const result = await runFlow(main, []);
  assert.equal(result.code, 0);
  assert.deepEqual(result.out, ["This folder isn't connected to an Inbots agent. Run /inbots:connect or /inbots:create."]);
});

test("running, with an absolute --data-dir holding an error", async () => {
  const data = tempFolder();
  writeWaiterError(data, "ag_1", "boom", new Date("2026-12-01T10:00:00Z"));
  const result = await runFlow(main, ["--data-dir", data], { env: connected, scenario: { "listen status": running() } });
  assert.equal(result.code, 0);
  assert.deepEqual(result.out, [
    "Agent:     scout (ag_1), workspace Home",
    "Listener:  running",
    "Waiting:   3 events on this machine",
    "Waiter:    failed at 2026-12-01T10:00:00.000Z: boom",
  ]);
  assertNoSecrets(everything(result), FAKE_KEY);
});

test("stopped → the listen line with the pin; an unsubstituted --data-dir with no env → can't read here", async () => {
  const result = await runFlow(main, ["--data-dir", "${CLAUDE_PLUGIN_DATA}"], { env: connected, scenario: { "listen status": stopped() } });
  assert.equal(result.code, 0);
  assert.equal(result.out[1], `Listener:  not running. Start it in a terminal: npx @inbots/cli@${cliVersion()} listen --url <your public URL>`);
  assert.equal(result.out.at(-1), CANT);
});

test("env CLAUDE_PLUGIN_DATA is the fallback", async () => {
  const result = await runFlow(main, [], { env: { ...connected, CLAUDE_PLUGIN_DATA: tempFolder() }, scenario: { "listen status": running() } });
  assert.equal(result.out.at(-1), "Waiter:    no errors");
});

test("not set up and damaged show the setup command", async () => {
  const setup = `In a terminal run: npx @inbots/cli@${cliVersion()} agent setup --agent ag_1`;
  const notSetUp = await runFlow(main, [], { env: connected, scenario: { "listen status": running([]) } });
  assert.deepEqual(notSetUp.out, [`Agent:     ag_1, not set up on this machine. ${setup}`, CANT]);
  const damaged = await runFlow(main, [], { env: connected, scenario: { "listen status": running([], [{ id: "ag_1" }]) } });
  assert.deepEqual(damaged.out, [`Agent:     ag_1, settings damaged. ${setup}`, CANT]);
});

test("unreadable and CLI missing → 1", async () => {
  const bad = await runFlow(main, [], { env: connected, scenario: { "listen status": { code: 1, stdout: { reason: "failed", headline: "Can't read it." } } } });
  assert.equal(bad.code, 1);
  assert.deepEqual(bad.err, ["Couldn't read this machine's Inbots status: Can't read it."]);
  const missing = await runFlow(main, [], { env: connected, cliPath: "/nonexistent/inbots.js" });
  assert.equal(missing.code, 1);
  assert.deepEqual(missing.err, [CLI_MISSING]);
});

test("an unknown flag → 2", async () => {
  assert.equal((await runFlow(main, ["--json"], { env: connected })).code, 2);
});

test("a bad INBOTS_AGENT_ID → the bad-id line, no CLI call, 1", async () => {
  const result = await runFlow(main, [], { env: { INBOTS_AGENT_ID: "../ag_1" }, scenario: {} });
  assert.equal(result.code, 1);
  assert.deepEqual(result.err, [BAD_ID]);
  assert.equal(callsIn(result.log).length, 0);
});
