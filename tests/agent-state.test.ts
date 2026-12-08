import assert from "node:assert/strict";
import { test } from "node:test";
import { readAgentState } from "../scripts/agent-state.ts";
import type { ScenarioEntry } from "./support/fake-cli.ts";
import { withScenario } from "./support/fake-cli.ts";
import { FAKE_CLI } from "./support/fake-cli.ts";
import { tempFolder } from "./support/flow.ts";

import { running, scout, stopped } from "./support/listen-status.ts";

function stateFor(entry: ScenarioEntry | undefined, cliPath = FAKE_CLI) {
  const { env } = withScenario(entry === undefined ? {} : { "listen status": entry });
  return readAgentState({ cwd: tempFolder(), env, out: () => {}, err: () => {}, cliPath }, "ag_1");
}

test("running and stopped (exit 1 is data)", async () => {
  assert.deepEqual(await stateFor(running()), { kind: "ok", name: "scout", workspace: "Home", listener: true, waiting: 3 });
  assert.deepEqual(await stateFor(stopped()), { kind: "ok", name: "scout", workspace: "Home", listener: false, waiting: 3 });
});

test("not in agents[] → not set up; in damaged[] or agents[i].damaged → damaged", async () => {
  assert.deepEqual(await stateFor(running([])), { kind: "not_set_up" });
  assert.deepEqual(await stateFor(running([], [{ id: "ag_1", reason: "bad json" }])), { kind: "damaged" });
  assert.deepEqual(await stateFor(running([{ ...scout, damaged: true }])), { kind: "damaged" });
});

test("failure JSON → unreadable with its headline", async () => {
  const state = await stateFor({ code: 1, stdout: { reason: "failed", headline: "Can't read the listener's state on this machine." } });
  assert.deepEqual(state, { kind: "unreadable", why: "Can't read the listener's state on this machine" });
});

test("bad JSON, another exit code, or no scenario → unreadable", async () => {
  assert.equal((await stateFor({ stdout: "not json\n" })).kind, "unreadable");
  assert.equal((await stateFor({ code: 3, stdout: { status: "running", agents: [] } })).kind, "unreadable");
  assert.equal((await stateFor(undefined)).kind, "unreadable");
});

test("CLI missing", async () => {
  assert.deepEqual(await stateFor(running(), "/nonexistent/inbots.js"), { kind: "cli_missing" });
});
