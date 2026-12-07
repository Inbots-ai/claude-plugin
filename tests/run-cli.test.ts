import assert from "node:assert/strict";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { test } from "node:test";
import { CLI_PATH, CliMissing, runCli } from "../scripts/run-cli.ts";
import { assertNoSecrets } from "./support/assert-no-secrets.ts";
import { FAKE_CLI, FAKE_KEY, callsIn, withScenario } from "./support/fake-cli.ts";

test("arguments reach the CLI unchanged, with no shell in between", async () => {
  const { env, log } = withScenario({ "agent list": { stdout: "[]\n" } });
  await runCli(["agent", "list", "a b; rm -rf x", "--json"], { cliPath: FAKE_CLI, env });
  assert.deepEqual(callsIn(log)[0]?.argv, ["agent", "list", "a b; rm -rf x", "--json"]);
});

test("exit codes and stdout come through; stderr isn't captured", async () => {
  for (const code of [0, 1, 2]) {
    const { env } = withScenario({ "listen status": { stdout: { status: "stopped" }, stderr: "warn\n", code } });
    const result = await runCli(["listen", "status", "--json"], { cliPath: FAKE_CLI, env });
    assert.equal(result.code, code);
    assert.deepEqual(JSON.parse(result.stdout), { status: "stopped" });
    assert.doesNotMatch(result.stdout, /warn/);
  }
});

test("a missing CLI rejects with CliMissing and spawns nothing", async () => {
  const { env, log } = withScenario({});
  const missing = join(mkdtempSync(join(tmpdir(), "inbots-")), "inbots.js");
  await assert.rejects(runCli(["listen", "status"], { cliPath: missing, env }), CliMissing);
  assert.equal(callsIn(log).length, 0);
});

test("the key reaches the CLI through env, and stdout carries it only where the CLI prints it", async () => {
  const { env, log } = withScenario({ "agent setup": {}, "listen status": { stdout: { status: "running" } } });
  const keyed = { ...env, INBOTS_AGENT_KEY: FAKE_KEY };
  const status = await runCli(["listen", "status", "--json"], { cliPath: FAKE_CLI, env: keyed });
  const calls = callsIn(log);
  assert.equal(calls[0]?.hasKey, true);
  assertNoSecrets([status.stdout, JSON.stringify(calls)], FAKE_KEY);

  const setup = await runCli(["agent", "setup", "--agent", "ag_1", "--new-key"], { cliPath: FAKE_CLI, env });
  assert.equal(setup.stdout.trim(), FAKE_KEY);
});

test("CLI_PATH points at the pinned CLI's entry, installed by npm ci", () => {
  assert.ok(CLI_PATH.endsWith(["node_modules", "@inbots", "cli", "dist", "inbots.js"].join(sep)));
  assert.ok(existsSync(CLI_PATH), `${CLI_PATH} is missing: run npm ci`);
});

test("stderr: capture returns the CLI's stderr instead of passing it on", async () => {
  const { env } = withScenario({ "agent setup": { stderr: "hand-run text\n" } });
  const result = await runCli(["agent", "setup", "--agent", "ag_1"], { cliPath: FAKE_CLI, env, stderr: "capture" });
  assert.equal(result.code, 0);
  assert.equal(result.stderr, "hand-run text\n");
});
