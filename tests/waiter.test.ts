import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readWaiterError } from "../scripts/waiter-errors.ts";
import { acquireLock, readLock } from "../scripts/waiter-lock.ts";
import { DAY_S, errorCause, MARGIN_S, mailNote, OWNER_CHECK_MS, REARM_NOTE, REMOVED_NOTE, RETRY_MS, run, type WaitResult, type WaiterDeps } from "../scripts/waiter.ts";
import { assertNoSecrets } from "./support/assert-no-secrets.ts";
import { FAKE_KEY } from "./support/fake-cli.ts";

const ME = 500;
const OWNER = 400;
const AGENT = "agent_1";
const msg = JSON.stringify({ event: "message.created", data: { messageId: "m1", summary: "secret plans" } });
const task = JSON.stringify({ event: "task.updated", data: { taskId: "t1" } });

type Options = {
  result?: WaitResult | Error;
  /** One per spawn, in order; the last one repeats. "hold" waits for h.finish. Instead of result and hold. */
  results?: (WaitResult | Error | "hold")[];
  missing?: "cli" | "node";
  alive?: (pid: number, sleeps: number) => boolean;
  env?: NodeJS.ProcessEnv;
  cliPath?: string | undefined;
  ppid?: number;
  owner?: number;
  /** Called on each sleep with its number (1-based). */
  onSleep?: (n: number, h: Harness) => void;
  /** Resolve the child only when the test says so (h.finish). */
  hold?: boolean;
};

type Harness = {
  dataDir: string;
  locks: string;
  code: number;
  stderr: string;
  spawned: string[][];
  spawnedAfterSleeps: number[];
  killed: number;
  findOwnerCalls: number;
  sleeps: number[];
  finish: (result: WaitResult) => void;
  stop: () => void;
};

async function waiter(opts: Options = {}, dataDir = mkdtempSync(join(tmpdir(), "inbots-waiter-"))): Promise<Harness> {
  let now = 1_000_000;
  let finish: (result: WaitResult) => void = () => {};
  let stop: () => void = () => {};
  const h: Harness = { dataDir, locks: join(dataDir, "locks"), code: -1, stderr: "", spawned: [], spawnedAfterSleeps: [], killed: 0, findOwnerCalls: 0, sleeps: [], finish: (r) => finish(r), stop: () => stop() };
  const alive = opts.alive ?? (() => true);
  const deps: WaiterDeps = {
    env: opts.env ?? { INBOTS_AGENT_ID: AGENT, INBOTS_AGENT_KEY: FAKE_KEY, CLAUDE_PLUGIN_DATA: dataDir },
    pid: ME,
    ppid: opts.ppid ?? OWNER,
    findOwner: () => {
      h.findOwnerCalls++;
      return opts.owner ?? OWNER;
    },
    isAlive: (pid) => pid === ME || alive(pid, h.sleeps.length),
    cliPath: "cliPath" in opts ? opts.cliPath : "/fake/inbots.js",
    spawnWait: (_cli, args) => {
      h.spawned.push(args);
      h.spawnedAfterSleeps.push(h.sleeps.length);
      const queued = opts.results?.[Math.min(h.spawned.length, opts.results.length) - 1];
      const result = queued ?? opts.result ?? { code: 0, stdout: "", stderr: "" };
      const done = new Promise<WaitResult>((resolve, reject) => {
        finish = resolve;
        if (result instanceof Error) reject(result);
        else if (result !== "hold" && !opts.hold) resolve(result);
      });
      return { done, kill: () => { h.killed++; finish({ code: 143, stdout: "", stderr: "" }); } };
    },
    missing: () => opts.missing,
    onStop: (fn) => void (stop = fn),
    sleep: async (ms) => {
      h.sleeps.push(ms);
      now += ms;
      opts.onSleep?.(h.sleeps.length, h);
      await new Promise((resolve) => setImmediate(resolve));
    },
    now: () => now,
    writeErr: (text) => void (h.stderr += text),
  };
  h.code = await run(deps);
  return h;
}

const errorFile = (h: Harness) => readWaiterError(h.dataDir, AGENT);
const lockFiles = (h: Harness) => (existsSync(h.locks) ? readdirSync(h.locks) : []);
const allText = (h: Harness) => [h.stderr, ...(existsSync(join(h.dataDir, "waiter-errors")) ? readdirSync(join(h.dataDir, "waiter-errors")).map((f) => readFileSync(join(h.dataDir, "waiter-errors", f), "utf8")) : [])];

test("no agent id, a bad agent id, or no CLAUDE_PLUGIN_DATA: exit 0, silent, nothing spawned", async () => {
  const dir = mkdtempSync(join(tmpdir(), "inbots-waiter-"));
  for (const env of [{ CLAUDE_PLUGIN_DATA: dir }, { INBOTS_AGENT_ID: "../x", CLAUDE_PLUGIN_DATA: dir }, { INBOTS_AGENT_ID: AGENT }]) {
    const h = await waiter({ env });
    assert.deepEqual({ code: h.code, stderr: h.stderr, spawned: h.spawned.length }, { code: 0, stderr: "", spawned: 0 });
  }
});

test("the CLI isn't installed: exit 0, silent, nothing spawned", async () => {
  const h = await waiter({ cliPath: undefined });
  assert.deepEqual({ code: h.code, stderr: h.stderr, spawned: h.spawned.length }, { code: 0, stderr: "", spawned: 0 });
});

test("mail: the counts-only note, exit 2, the error file cleared, the lock released", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "inbots-waiter-"));
  const { writeWaiterError } = await import("../scripts/waiter-errors.ts");
  writeWaiterError(dataDir, AGENT, "an old failure");
  const h = await waiter({ result: { code: 0, stdout: `${msg}\n${msg}\n${task}\n`, stderr: "" } }, dataDir);
  assert.equal(h.code, 2);
  assert.equal(h.stderr, "Inbots: new mail — 2 messages, 1 task update. Call mcp__plugin_inbots_inbots__check_inbox and mcp__plugin_inbots_inbots__list_task.\n");
  assert.equal(errorFile(h), undefined);
  assert.deepEqual(lockFiles(h), []);
  assertNoSecrets(allText(h), FAKE_KEY);
  assertNoSecrets(allText(h), "secret plans");
});

test("the spawn asks for the time left in the day and watches the waiter's own pid", async () => {
  const h = await waiter();
  assert.deepEqual(h.spawned, [["agent", "events", "--agent", AGENT, "--wait", String(DAY_S - MARGIN_S), "--while-pid", String(ME)]]);
});

test("note forms: singulars, other updates, a warning line", () => {
  assert.equal(mailNote([msg], undefined), "Inbots: new mail — 1 message. Call mcp__plugin_inbots_inbots__check_inbox and mcp__plugin_inbots_inbots__list_task.\n");
  assert.equal(mailNote([task, "not json", JSON.stringify({ event: "agent.updated" })], undefined), "Inbots: new mail — 1 task update, 2 other updates. Call mcp__plugin_inbots_inbots__check_inbox and mcp__plugin_inbots_inbots__list_task.\n");
  assert.equal(
    mailNote([msg], "Couldn't mark 1 event delivered."),
    "Inbots: new mail — 1 message. Call mcp__plugin_inbots_inbots__check_inbox and mcp__plugin_inbots_inbots__list_task.\nInbots warning: Couldn't mark 1 event delivered.\n",
  );
});

test("a child warning on stderr becomes the second line", async () => {
  const h = await waiter({ result: { code: 0, stdout: `${msg}\n`, stderr: "\n  Couldn't mark 1 event delivered.\nmore\n" } });
  assert.equal(h.stderr, "Inbots: new mail — 1 message. Call mcp__plugin_inbots_inbots__check_inbox and mcp__plugin_inbots_inbots__list_task.\nInbots warning: Couldn't mark 1 event delivered.\n");
});

test("deadline with no mail: the re-arm note, exit 2", async () => {
  const h = await waiter();
  assert.deepEqual({ code: h.code, stderr: h.stderr }, { code: 2, stderr: REARM_NOTE });
  assert.equal(REARM_NOTE, "Inbots: no new mail; waiting again.\n");
});

const MAIL: WaitResult = { code: 0, stdout: `${msg}\n`, stderr: "" };
const FAILED: WaitResult = { code: 1, stdout: "", stderr: "\nThis agent isn't set up on this machine.\nTo set it up…\n" };
const ONE_MESSAGE = mailNote([msg], undefined);
const PAUSE = RETRY_MS / OWNER_CHECK_MS;

test("the CLI fails, then has mail: it tries again after 30 s and rings, with nothing said about the failure", async () => {
  let duringPause: string | undefined;
  const h = await waiter({ results: [FAILED, MAIL], onSleep: (n, h) => n === 3 && (duringPause = errorFile(h)?.headline) });
  assert.deepEqual({ code: h.code, stderr: h.stderr, spawned: h.spawned.length }, { code: 2, stderr: ONE_MESSAGE, spawned: 2 });
  assert.equal(h.spawnedAfterSleeps[1], 1 + PAUSE); // the first wait's owner check, then the pause
  assert.equal(duringPause, "This agent isn't set up on this machine.");
  assert.equal(errorFile(h), undefined);
  assert.deepEqual(lockFiles(h), []);
});

test("the CLI fails all day: silent until the day is over, then one re-arm note, and the error stays", async () => {
  const h = await waiter({ results: [{ code: 3, stdout: "", stderr: "" }] });
  assert.deepEqual({ code: h.code, stderr: h.stderr }, { code: 2, stderr: REARM_NOTE });
  assert.ok(h.spawned.length > 1000 && h.spawned.length <= (DAY_S * 1000) / RETRY_MS, `${h.spawned.length} tries`);
  assert.equal(errorFile(h)?.headline, "inbots agent events exited with code 3");
});

test("the spawn fails, then works: the error file, then the ring", async () => {
  let duringPause: string | undefined;
  const error = Object.assign(new Error("spawn node EAGAIN"), { code: "EAGAIN", syscall: "spawn node", path: "node" });
  const h = await waiter({ results: [error, MAIL], onSleep: (n, h) => n === 3 && (duringPause = errorFile(h)?.headline) });
  assert.deepEqual({ code: h.code, stderr: h.stderr }, { code: 2, stderr: ONE_MESSAGE });
  assert.equal(duringPause, "couldn't start node (EAGAIN)");
});

test("the CLI fails after it took events: they still ring, with the error as the warning", async () => {
  const h = await waiter({ results: [{ code: 1, stdout: `${msg}\n${task}\n`, stderr: "inbots: EACCES\n" }] });
  assert.deepEqual({ code: h.code, stderr: h.stderr }, { code: 2, stderr: mailNote([msg, task], "inbots: EACCES") });
  assert.equal(errorFile(h)?.headline, "inbots: EACCES");
  assertNoSecrets(allText(h), FAKE_KEY);
  assertNoSecrets(allText(h), "secret plans");
});

test("stopped after the CLI took events: they still ring", async () => {
  const h = await waiter({ results: ["hold"], onSleep: (n, h) => {
    if (n !== 1) return;
    h.finish(MAIL);
    h.stop();
  } });
  assert.deepEqual({ code: h.code, stderr: h.stderr }, { code: 2, stderr: ONE_MESSAGE });
});

test("a retry that is still waiting after 5 s clears the error", async () => {
  let cleared: boolean | undefined;
  const h = await waiter({ results: [FAILED, "hold"], onSleep: (n, h) => {
    if (n !== 1 + PAUSE + 2) return; // the second wait's second owner check: the first one has run
    cleared = errorFile(h) === undefined;
    h.finish(MAIL);
  } });
  assert.equal(cleared, true);
  assert.equal(h.code, 2);
});

for (const [name, opts] of [
  ["stopped", { onSleep: (n: number, h: Harness) => n === 3 && h.stop() }],
  ["the owner dies", { alive: (pid: number, sleeps: number) => pid !== OWNER || sleeps < 3 }],
] as [string, Options][]) {
  test(`${name} during the pause: exit 0 at the next 5 s check, no other try, the lock released`, async () => {
    const h = await waiter({ results: [FAILED], ...opts });
    assert.deepEqual({ code: h.code, stderr: h.stderr, spawned: h.spawned.length, sleeps: h.sleeps.length }, { code: 0, stderr: "", spawned: 1, sleeps: 3 });
    assert.deepEqual(lockFiles(h), []);
  });
}

for (const [missing, note] of [["cli", REMOVED_NOTE], ["node", REARM_NOTE]] as const) {
  test(`the CLI fails and the ${missing}'s file is gone: no other try, one note, the error stays`, async () => {
    const h = await waiter({ results: [FAILED], missing });
    assert.deepEqual({ code: h.code, stderr: h.stderr, spawned: h.spawned.length }, { code: 2, stderr: note, spawned: 1 });
    assert.equal(errorFile(h)?.headline, "This agent isn't set up on this machine.");
    assert.deepEqual(lockFiles(h), []);
  });
}

test("the lock is held during the pause, so another turn's waiter can't pile up", async () => {
  let held: number | undefined;
  await waiter({ results: [FAILED, MAIL], onSleep: (n, h) => n === 3 && (held = readLock(h.locks, AGENT)?.pid) });
  assert.equal(held, ME);
});

test("the owner dies mid-wait: the child is killed, the lock released, exit 0, no error", async () => {
  const h = await waiter({ hold: true, alive: (pid, sleeps) => pid !== OWNER || sleeps < 2 });
  assert.deepEqual({ code: h.code, killed: h.killed, stderr: h.stderr }, { code: 0, killed: 1, stderr: "" });
  assert.deepEqual(h.sleeps, [5000, 5000]);
  assert.deepEqual(lockFiles(h), []);
  assert.equal(errorFile(h), undefined);
});

test("stopped (SIGTERM): the child is killed, the lock released, exit 0", async () => {
  const h = await waiter({ hold: true, onSleep: (n, h) => n === 1 && h.stop() });
  assert.deepEqual({ code: h.code, killed: h.killed, stderr: h.stderr }, { code: 0, killed: 1, stderr: "" });
  assert.deepEqual(lockFiles(h), []);
});

test("same process, holder alive for 10 s: exit 0, nothing spawned, no process lookup", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "inbots-waiter-"));
  acquireLock(join(dataDir, "locks"), AGENT, { pid: 777, ownerPid: OWNER }, () => true);
  const h = await waiter({}, dataDir);
  assert.deepEqual({ code: h.code, spawned: h.spawned.length, findOwnerCalls: h.findOwnerCalls }, { code: 0, spawned: 0, findOwnerCalls: 0 });
  assert.equal(h.sleeps.reduce((a, b) => a + b, 0), 10000);
  assert.deepEqual(readLock(h.locks, AGENT), { pid: 777, ownerPid: OWNER });
});

test("same process, holder dies at 3 s: takes over and spawns", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "inbots-waiter-"));
  acquireLock(join(dataDir, "locks"), AGENT, { pid: 777, ownerPid: OWNER }, () => true);
  const h = await waiter({ alive: (pid, sleeps) => pid !== 777 || sleeps < 3 }, dataDir);
  assert.deepEqual({ code: h.code, spawned: h.spawned.length }, { code: 2, spawned: 1 });
});

test("Windows-like: the parent is a shell, so the owner is looked up once and used", async () => {
  const h = await waiter({ ppid: 9999, owner: OWNER, hold: true, alive: (pid, sleeps) => pid !== OWNER || sleeps < 1 });
  assert.equal(h.findOwnerCalls, 1);
  assert.equal(h.killed, 1); // the owner check used OWNER, not the shell's pid
});

test("other process: retries every 5 s and takes over when the holder dies", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "inbots-waiter-"));
  acquireLock(join(dataDir, "locks"), AGENT, { pid: 777, ownerPid: 888 }, () => true);
  const h = await waiter({ alive: (pid, sleeps) => pid !== 777 || sleeps < 2 }, dataDir);
  assert.deepEqual({ code: h.code, spawned: h.spawned.length }, { code: 2, spawned: 1 });
  assert.deepEqual(h.sleeps.slice(0, 2), [5000, 5000]); // two lock retries (then the owner check's first sleep)
  assert.deepEqual(lockFiles(h), []); // the wait slot and the lock are both gone
});

test("other process: a second waiter from the same owner exits 0 at once (no pile-up)", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "inbots-waiter-"));
  const locks = join(dataDir, "locks");
  acquireLock(locks, AGENT, { pid: 777, ownerPid: 888 }, () => true);
  const { claimWaitSlot } = await import("../scripts/waiter-lock.ts");
  assert.equal(claimWaitSlot(locks, AGENT, OWNER, 600, () => true), true); // turn 1's waiter, still queued
  const h = await waiter({}, dataDir);
  assert.deepEqual({ code: h.code, spawned: h.spawned.length, sleeps: h.sleeps.length }, { code: 0, spawned: 0, sleeps: 0 });
});

test("other process: a dead waiter's slot is replaced", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "inbots-waiter-"));
  const locks = join(dataDir, "locks");
  acquireLock(locks, AGENT, { pid: 777, ownerPid: 888 }, () => true);
  const { claimWaitSlot } = await import("../scripts/waiter-lock.ts");
  claimWaitSlot(locks, AGENT, OWNER, 600, () => true);
  const h = await waiter({ alive: (pid, sleeps) => pid !== 600 && (pid !== 777 || sleeps < 1) }, dataDir);
  assert.deepEqual({ code: h.code, spawned: h.spawned.length }, { code: 2, spawned: 1 });
});

test("other process: our owner dies while queued, exit 0", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "inbots-waiter-"));
  acquireLock(join(dataDir, "locks"), AGENT, { pid: 777, ownerPid: 888 }, () => true);
  const h = await waiter({ alive: (pid, sleeps) => pid !== OWNER || sleeps < 1 }, dataDir);
  assert.deepEqual({ code: h.code, spawned: h.spawned.length }, { code: 0, spawned: 0 });
  assert.deepEqual(lockFiles(h), [`${AGENT}.lock`]); // only the other session's lock is left
});

test("errorCause: just the cause, never \"the mail waiter failed\" again", () => {
  const fsError = Object.assign(new Error("EACCES: permission denied, open '/d/locks/a.lock'"), { code: "EACCES", syscall: "open", path: "/d/locks/a.lock" });
  assert.equal(errorCause(fsError), "EACCES on /d/locks/a.lock");
  assert.equal(errorCause(Object.assign(new Error("x"), { code: "EMFILE" })), "EMFILE");
  assert.equal(errorCause(new Error("something odd")), "something odd");
  assert.equal(errorCause("thrown string"), "thrown string");
});
