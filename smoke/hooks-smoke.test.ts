// The plugin's real hook commands, read from hooks.json, run through each OS's shell against the real pinned CLI.
// CI only (npm run smoke): it starts real processes and waits on real clocks.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { CLI_PATH } from "../scripts/run-cli.ts";
import { assertNoSecrets } from "../tests/support/assert-no-secrets.ts";
import { FAKE_KEY } from "../tests/support/fake-cli.ts";
import { queueFakeTaskEvent, queuedCount, setUpFakeAgent } from "../tests/support/fake-agent-queue.ts";
import { GIT_BASH, PLUGIN_ROOT, WAITER_SCRIPT, hookCommands, runHook } from "../tests/support/hook-command.ts";
import { findPids } from "../tests/support/process-tree.ts";

const PIN: string = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).dependencies["@inbots/cli"];
const MAIL_NOTE = "Inbots: new mail — 1 task update. Call mcp__plugin_inbots_inbots__check_inbox and mcp__plugin_inbots_inbots__list_task.\n";
const waiter = hookCommands("Stop").find((command) => command.includes(WAITER_SCRIPT))!;
const others = [...hookCommands("SessionStart"), ...hookCommands("UserPromptSubmit"), ...hookCommands("Stop")].filter((command) => !command.includes(WAITER_SCRIPT));

type Setup = { home: string; data: string; agentId: string; env: NodeJS.ProcessEnv };
const made: Setup[] = [];
const seen: string[] = []; // every stdout, stderr and error file, for assertNoSecrets

function setup(withId = true): Setup {
  const home = mkdtempSync(join(tmpdir(), "inbots-smoke-home-"));
  const data = mkdtempSync(join(tmpdir(), "inbots-smoke-data-"));
  const agentId = `smoke_${randomBytes(4).toString("hex")}`;
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    CLAUDE_PLUGIN_DATA: data,
    INBOTS_AGENT_KEY: FAKE_KEY,
    INBOTS_API_URL: "http://127.0.0.1:9", // any network call fails at once, never reaches production
  };
  if (withId) env.INBOTS_AGENT_ID = agentId;
  else delete env.INBOTS_AGENT_ID;
  const fresh = { home, data, agentId, env };
  made.push(fresh);
  return fresh;
}

function errorFiles(s: Setup): string[] {
  const dir = join(s.data, "waiter-errors");
  return existsSync(dir) ? readdirSync(dir).map((name) => readFileSync(join(dir, name), "utf8")) : [];
}

afterEach(() => {
  for (const s of made.splice(0)) {
    for (const { pid } of findPids(s.agentId)) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // already gone
      }
    }
    seen.push(...errorFiles(s));
    rmSync(s.home, { recursive: true, force: true });
    rmSync(s.data, { recursive: true, force: true });
  }
  assertNoSecrets(seen, FAKE_KEY);
});

async function mailCase(shell: "platform" | "git-bash") {
  const s = setup();
  setUpFakeAgent(s.home, s.agentId);
  queueFakeTaskEvent(s.home, s.agentId);
  const result = await runHook(waiter, { env: s.env, shell }).done;
  seen.push(result.stdout, result.stderr);
  assert.deepEqual(
    { code: result.code, stderr: result.stderr, errors: errorFiles(s) },
    { code: 2, stderr: MAIL_NOTE, errors: [] },
  );
  assert.ok(result.ms < 15000, `took ${result.ms} ms`);
  assert.equal(queuedCount(s.home, s.agentId), 0);
  assert.deepEqual(readdirSync(join(s.data, "locks")), []);
}

test("1: queued mail wakes the session with the counts-only note, and the queue is emptied", () => mailCase("platform"));

test("1b, Windows: the same through Git Bash", { skip: process.platform !== "win32" || !existsSync(GIT_BASH) }, () => mailCase("git-bash"));

test("2: no agent id: exit 0, silent, within 5 s", async () => {
  const s = setup(false);
  const result = await runHook(waiter, { env: s.env }).done;
  seen.push(result.stdout, result.stderr);
  assert.deepEqual({ code: result.code, stdout: result.stdout, stderr: result.stderr }, { code: 0, stdout: "", stderr: "" });
  assert.ok(result.ms < 5000, `took ${result.ms} ms`);
});

test("3: deadline: the CLI's --wait 2 with nothing queued ends empty, exit 0", async () => {
  const s = setup();
  setUpFakeAgent(s.home, s.agentId);
  const started = Date.now();
  const result = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(process.execPath, [CLI_PATH, "agent", "events", "--agent", s.agentId, "--wait", "2"], { env: s.env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (c: string) => (stdout += c));
    child.stderr.setEncoding("utf8").on("data", (c: string) => (stderr += c));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
  const ms = Date.now() - started;
  seen.push(result.stdout, result.stderr);
  assert.deepEqual({ code: result.code, stdout: result.stdout }, { code: 0, stdout: "" });
  assert.ok(ms >= 1500 && ms < 10000, `took ${ms} ms`);
});

async function waitForChild(agentId: string): Promise<{ pid: number; ppid: number }> {
  for (let i = 0; i < 100; i++) {
    const [cli] = findPids(agentId);
    if (cli !== undefined) return cli;
    await sleep(200);
  }
  assert.fail("the waiter never started its CLI child");
}

async function goneWithin(agentId: string, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (findPids(agentId).length === 0) return true;
    await sleep(100);
  }
  return findPids(agentId).length === 0;
}

test("4: the waiter is killed (SIGKILL / TerminateProcess): its CLI child is gone within 2 s", async () => {
  const s = setup();
  setUpFakeAgent(s.home, s.agentId);
  const run = runHook(waiter, { env: s.env });
  const cli = await waitForChild(s.agentId);
  process.kill(cli.ppid, "SIGKILL"); // the waiter: --while-pid is all that ends the child now
  assert.ok(await goneWithin(s.agentId, 2000), "the CLI child outlived its waiter by 2 s");
  const result = await run.done;
  seen.push(result.stdout, result.stderr);
});

test("4b, POSIX: SIGTERM to the waiter ends its child at once, exit 0, silent", { skip: process.platform === "win32" }, async () => {
  const s = setup();
  setUpFakeAgent(s.home, s.agentId);
  const run = runHook(waiter, { env: s.env });
  const cli = await waitForChild(s.agentId);
  process.kill(cli.ppid, "SIGTERM");
  const result = await run.done;
  seen.push(result.stdout, result.stderr);
  assert.deepEqual({ code: result.code, stderr: result.stderr }, { code: 0, stderr: "" });
  assert.ok(await goneWithin(s.agentId, 2000), "the CLI child outlived SIGTERM by 2 s");
});

test("5: the installed CLI is the pinned version", async () => {
  const out = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.execPath, [CLI_PATH, "--version"], { stdio: ["ignore", "pipe", "inherit"] });
    let text = "";
    child.stdout.setEncoding("utf8").on("data", (c: string) => (text += c));
    child.on("error", reject);
    child.on("close", () => resolve(text.trim()));
  });
  assert.equal(out, PIN);
});

test("6: the other hook commands and status never exit 2 (it would wake or block the session)", async () => {
  const status = `node --disable-warning=ExperimentalWarning "\${CLAUDE_PLUGIN_ROOT}/scripts/main.mjs" status --data-dir "DATA"`;
  assert.ok(others.length > 0, "hooks.json has no non-waiter command to check");
  for (const state of ["set up", "not set up", "no id"] as const) {
    const s = setup(state !== "no id");
    if (state === "set up") setUpFakeAgent(s.home, s.agentId);
    for (const command of [...others, status.replace("DATA", s.data)]) {
      const result = await runHook(command, { env: s.env }).done;
      seen.push(result.stdout, result.stderr);
      assert.notEqual(result.code, 2, `${state}: ${command}`);
      assert.ok(result.ms < 10000, `${state}: ${command} took ${result.ms} ms`);
    }
  }
});

test("the smoke runs the plugin from this checkout", () => {
  assert.ok(existsSync(join(PLUGIN_ROOT, WAITER_SCRIPT)));
});
