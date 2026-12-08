import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runCli } from "../scripts/run-cli.ts";
import { assertNoSecrets } from "./support/assert-no-secrets.ts";
import { FAKE_CLI, FAKE_KEY, withScenario } from "./support/fake-cli.ts";

test("an unknown command exits 2", async () => {
  const { env } = withScenario({});
  assert.equal((await runCli(["nope", "x"], { cliPath: FAKE_CLI, env })).code, 2);
});

test("the log records whether a key was set, never the key", async () => {
  const { env, log } = withScenario({ "listen status": { stdout: {} } });
  await runCli(["listen", "status"], { cliPath: FAKE_CLI, env: { ...env, INBOTS_AGENT_KEY: FAKE_KEY } });
  assert.match(readFileSync(log, "utf8"), /"hasKey":true/);
  assertNoSecrets([readFileSync(log, "utf8")], FAKE_KEY);
});
