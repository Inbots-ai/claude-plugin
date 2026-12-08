import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { findOwnerPid, isShell, type ProcessInfo } from "../scripts/owner-pid.ts";

const table = (rows: Record<number, ProcessInfo>) => (pid: number) => {
  const row = rows[pid];
  if (row === undefined) throw new Error(`no process ${pid}`);
  return row;
};

test("shell names on every OS", () => {
  for (const name of ["sh", "/bin/zsh", "-zsh", "bash", "dash", "cmd.exe", "CMD.EXE", "powershell.exe", "pwsh", "C:\\Program Files\\Git\\usr\\bin\\bash.exe"]) {
    assert.equal(isShell(name), true, name);
  }
  for (const name of ["claude", "node", "/Applications/Claude.app/Contents/MacOS/claude", "claude.exe", "Code.exe"]) {
    assert.equal(isShell(name), false, name);
  }
});

test("the parent isn't a shell: it's the owner", () => {
  assert.equal(findOwnerPid(10, table({ 10: { ppid: 1, name: "claude" } })), 10);
});

test("cmd.exe in between: one hop up", () => {
  assert.equal(findOwnerPid(10, table({ 10: { ppid: 20, name: "cmd.exe" }, 20: { ppid: 1, name: "claude.exe" } })), 20);
});

test("sh → bash → claude: two hops", () => {
  assert.equal(findOwnerPid(10, table({ 10: { ppid: 20, name: "sh" }, 20: { ppid: 30, name: "bash" }, 30: { ppid: 1, name: "claude" } })), 30);
});

test("three shells: stops at the hop limit", () => {
  const rows = table({ 10: { ppid: 20, name: "sh" }, 20: { ppid: 30, name: "sh" }, 30: { ppid: 40, name: "sh" }, 40: { ppid: 1, name: "sh" } });
  assert.equal(findOwnerPid(10, rows), 40);
});

test("the parent can't be read: the parent pid", () => {
  assert.equal(findOwnerPid(10, () => { throw new Error("no ps"); }), 10);
  assert.equal(findOwnerPid(10, table({ 10: { ppid: 20, name: "sh" } })), 10);
});

// Real processes: start the probe the way Claude Code starts a hook command (a shell), and check the owner it
// finds is this test process.
const PROBE = fileURLToPath(new URL("./support/owner-pid-probe.mjs", import.meta.url));

function probeOwner(command: string, args: string[], shell: boolean): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { shell, stdio: ["ignore", "pipe", "inherit"], windowsHide: true });
    let out = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => (out += chunk));
    child.on("error", reject);
    child.on("close", () => resolve(out.trim()));
  });
}

const nodeCommand = `"${process.execPath}" --disable-warning=ExperimentalWarning "${PROBE}"`;

test("real: through the platform shell (sh -c, or cmd.exe on Windows), the owner is this process", async () => {
  assert.equal(await probeOwner(nodeCommand, [], true), String(process.pid));
});

const GIT_BASH = "C:\\Program Files\\Git\\bin\\bash.exe";
test("real, Windows: through Git Bash, the owner is this process", { skip: process.platform !== "win32" || !existsSync(GIT_BASH) }, async () => {
  const unix = (p: string) => p.replace(/\\/g, "/");
  assert.equal(await probeOwner(GIT_BASH, ["-c", `"${unix(process.execPath)}" --disable-warning=ExperimentalWarning "${unix(PROBE)}"`], false), String(process.pid));
});
