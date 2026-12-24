// The mail waiter. Claude Code runs it as an async asyncRewake hook on SessionStart, UserPromptSubmit and Stop. It waits
// for this agent's next Inbots event with `inbots agent events --wait`, then exits 2 with a counts-only note, which wakes
// the session. An error never wakes the session: it goes to the last-error file, and the waiter tries again until
// waiting works. If it exited instead, an idle session would miss all later mail: only a turn starts a new waiter.
// Keep both turn hooks. UserPromptSubmit starts a waiter as a turn begins, because Stop doesn't run after a turn that is
// interrupted or fails. It also runs for a turn that a ring started, but Claude Code's docs don't promise that. Stop
// covers that changing, and a ring during a turn, which leaves no waiter until the turn ends.
// It never reads stdin, and nothing it writes holds a key or a message body.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { AGENT_ID, TOOL_PREFIX } from "./env-names.ts";
import { findOwnerPid, readProcess } from "./owner-pid.ts";
import { CLI_PATH } from "./run-cli.ts";
import { SAFE_NAME } from "./io.ts";
import { clearWaiterError, writeWaiterError } from "./waiter-errors.ts";
import { acquireLock, claimWaitSlot, readLock, releaseLock, releaseWaitSlot } from "./waiter-lock.ts";

export const DAY_S = 86400; // the hook's timeout
export const MARGIN_S = 60;
export const OWNER_CHECK_MS = 5000;
export const LOCK_RETRY_MS = 5000;
export const RETRY_MS = 30000; // after the CLI fails; a failed try costs about 0.2 s of CPU
export const SAME_PROCESS_RECHECK_MS = 1000;
export const SAME_PROCESS_WINDOW_MS = 10000;

export const REARM_NOTE = "Inbots: no new mail; waiting again.\n";
// Nothing can wake the session after this: its hooks still point at the removed folder until a restart.
export const REMOVED_NOTE = "Inbots: the plugin's files were removed, so new mail can't wake this session. Tell the user to restart Claude Code in this folder.\n";

export type WaitResult = { code: number; stdout: string; stderr: string };
export type WaitChild = { done: Promise<WaitResult>; kill: () => void };

export type WaiterDeps = {
  env: NodeJS.ProcessEnv;
  pid: number;
  ppid: number;
  findOwner: () => number;
  isAlive: (pid: number) => boolean;
  cliPath: string | undefined; // undefined: the CLI isn't installed (the session-start note reports it)
  spawnWait: (cliPath: string, args: string[]) => WaitChild; // rejects `done` if it can't start
  missing: () => "cli" | "node" | undefined; // a file this waiter was started from that is gone, so a retry can't work
  onStop: (stop: () => void) => void;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  writeErr: (text: string) => void;
};

export async function run(d: WaiterDeps): Promise<number> {
  const agentId = d.env[AGENT_ID];
  const dataDir = d.env.CLAUDE_PLUGIN_DATA;
  if (agentId === undefined || !SAFE_NAME.test(agentId) || !dataDir || d.cliPath === undefined) return 0;

  const deadline = d.now() + (DAY_S - MARGIN_S) * 1000;
  const locks = join(dataDir, "locks");
  let stopped = false;
  let child: WaitChild | undefined;
  d.onStop(() => {
    stopped = true;
    child?.kill();
  });

  let ownerPid = d.ppid;
  let holdsLock = false;
  let holdsSlot = false;
  try {
    // A live lock held for our parent means our parent is the owner (macOS and Linux: the shell execs), so a later
    // turn's waiter skips the process lookup. Otherwise find the owner (Windows: cmd.exe sits in between).
    const held = readLock(locks, agentId);
    const ours = held !== undefined && held.ownerPid === d.ppid && d.isAlive(held.pid) && d.isAlive(held.ownerPid);
    if (!ours) ownerPid = d.findOwner();

    let sameSince: number | undefined;
    for (;;) {
      if (stopped) return 0;
      const result = acquireLock(locks, agentId, { pid: d.pid, ownerPid }, d.isAlive);
      if (result === "acquired") break;
      if (result === "same_process") {
        // This process already has a waiter. Give it 10 s to end (Claude Code may be replacing it), then leave it be.
        sameSince ??= d.now();
        if (d.now() - sameSince >= SAME_PROCESS_WINDOW_MS) return 0;
        await d.sleep(SAME_PROCESS_RECHECK_MS);
        continue;
      }
      // Another session holds this agent. Queue once per Claude Code process.
      sameSince = undefined;
      if (!holdsSlot) {
        if (!claimWaitSlot(locks, agentId, ownerPid, d.pid, d.isAlive)) return 0;
        holdsSlot = true;
      }
      if (!d.isAlive(ownerPid)) return 0;
      if (d.now() >= deadline) {
        clearWaiterError(dataDir, agentId);
        d.writeErr(REARM_NOTE);
        return 2;
      }
      await d.sleep(LOCK_RETRY_MS);
    }
    holdsLock = true;
    if (holdsSlot) {
      releaseWaitSlot(locks, agentId, ownerPid, d.pid);
      holdsSlot = false;
    }

    for (;;) {
      const remaining = Math.max(1, Math.floor((deadline - d.now()) / 1000));
      const waiting = d.spawnWait(d.cliPath, ["agent", "events", "--agent", agentId, "--wait", String(remaining), "--while-pid", String(d.pid)]);
      child = waiting;
      if (stopped) waiting.kill();

      let finished = false;
      let ownerGone = false;
      const watchOwner = async () => {
        while (!finished) {
          await d.sleep(OWNER_CHECK_MS);
          if (finished) return;
          if (!d.isAlive(ownerPid)) {
            ownerGone = true;
            waiting.kill();
            return;
          }
          clearWaiterError(dataDir, agentId); // still waiting after 5 s: it works again
        }
      };
      void watchOwner();
      const result = await waiting.done
        .catch((error: unknown): WaitResult => ({ code: 1, stdout: "", stderr: errorCause(error) }))
        .finally(() => {
          finished = true;
        });

      // Lines first, whatever the exit code and even when stopped: the CLI has already taken these events, so
      // nothing else will ring for them.
      const lines = result.stdout.split("\n").filter((line) => line.trim() !== "");
      if (lines.length === 0 && (stopped || ownerGone)) return 0;
      const failed = result.code !== 0;
      if (failed) writeWaiterError(dataDir, agentId, firstLine(result.stderr) ?? `inbots agent events exited with code ${result.code}`);
      else clearWaiterError(dataDir, agentId);
      if (lines.length > 0) {
        d.writeErr(mailNote(lines, firstLine(result.stderr)));
        return 2;
      }
      const missing = failed ? d.missing() : undefined;
      if (missing === "cli") {
        d.writeErr(REMOVED_NOTE);
        return 2;
      }
      // Node gone (an upgrade): the turn this note starts ends with a new waiter, on the Node that is now on PATH.
      if (!failed || missing === "node") {
        d.writeErr(REARM_NOTE);
        return 2;
      }
      for (let waited = 0; waited < RETRY_MS; waited += OWNER_CHECK_MS) {
        await d.sleep(OWNER_CHECK_MS);
        if (stopped || !d.isAlive(ownerPid)) return 0;
      }
      if (d.now() >= deadline) {
        d.writeErr(REARM_NOTE);
        return 2;
      }
    }
  } catch (error) {
    writeWaiterError(dataDir, agentId, errorCause(error)); // before the lock was held: the next turn's waiter tries again
    return 0;
  } finally {
    if (holdsSlot) releaseWaitSlot(locks, agentId, ownerPid, d.pid);
    if (holdsLock) releaseLock(locks, agentId, d.pid);
  }
}

// Counts only: the event lines carry ids and summaries, which stay out of the session until the agent reads them.
export function mailNote(lines: string[], warning: string | undefined): string {
  let messages = 0;
  let tasks = 0;
  let other = 0;
  for (const line of lines) {
    const event = eventName(line);
    if (event === "message.created") messages++;
    else if (event?.startsWith("task.")) tasks++;
    else other++;
  }
  const parts = [count(messages, "message"), count(tasks, "task update"), count(other, "other update")].filter((part) => part !== "");
  const note = `Inbots: new mail — ${parts.join(", ")}. Call ${TOOL_PREFIX}check_inbox and ${TOOL_PREFIX}list_task.\n`;
  return warning === undefined ? note : `${note}Inbots warning: ${warning}\n`;
}

function eventName(line: string): string | undefined {
  try {
    const value: unknown = JSON.parse(line);
    const event = (value as { event?: unknown } | null)?.event;
    return typeof event === "string" ? event : undefined;
  } catch {
    return undefined;
  }
}

function count(n: number, noun: string): string {
  return n === 0 ? "" : `${n} ${noun}${n === 1 ? "" : "s"}`;
}

function firstLine(text: string): string | undefined {
  const line = text.split("\n").find((l) => l.trim() !== "");
  return line === undefined ? undefined : line.trim().slice(0, 200);
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: it exists but belongs to someone else.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function spawnWait(cliPath: string, args: string[]): WaitChild {
  // No shell; the key reaches the CLI through the inherited env only.
  const child = spawn(process.execPath, [cliPath, ...args], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
  const done = new Promise<WaitResult>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
  return { done, kill: () => void child.kill() };
}

export async function main(): Promise<void> {
  const code = await run({
    env: process.env,
    pid: process.pid,
    ppid: process.ppid,
    findOwner: () => findOwnerPid(process.ppid, readProcess),
    isAlive,
    cliPath: existsSync(CLI_PATH) ? CLI_PATH : undefined,
    spawnWait,
    missing: () => (!existsSync(CLI_PATH) ? "cli" : !existsSync(process.execPath) ? "node" : undefined),
    onStop: (stop) => {
      process.on("SIGTERM", stop);
      process.on("SIGINT", stop);
    },
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: Date.now,
    writeErr: (text) => void process.stderr.write(text),
  });
  // Exit once stderr is flushed: the owner check's timer would otherwise keep the process up to 5 s longer.
  process.stderr.write("", () => process.exit(code));
}

// Just the cause: the note and /inbots:status already say "the mail waiter failed".
export function errorCause(error: unknown): string {
  const { code, path, syscall, message } = (error ?? {}) as NodeJS.ErrnoException;
  if (!code) return message ?? String(error);
  if (syscall?.startsWith("spawn")) return `couldn't start ${path ?? "the CLI"} (${code})`;
  return path ? `${code} on ${path}` : code;
}
