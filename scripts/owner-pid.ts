// Finds the Claude Code process that ran this hook: the first ancestor that isn't a shell. On macOS the hook's
// parent is claude itself (the shell execs; spiked in A2's plan). On Windows cmd.exe stays in between, so the walk
// goes one hop up. If the parent can't be read, the parent pid is used: a wrong owner only makes a waiter live
// longer, never ring twice.
import { execFileSync } from "node:child_process";

export type ProcessInfo = { ppid: number; name: string };
export type ReadProcess = (pid: number) => ProcessInfo;

const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh", "fish", "cmd", "powershell", "pwsh"]);
const MAX_HOPS = 3;

export function isShell(name: string): boolean {
  // "/bin/zsh", "-zsh" (a login shell), "cmd.exe", "C:\...\bash.exe" → zsh, zsh, cmd, bash
  const base = name.trim().split(/[\\/]/).pop()!.replace(/^-/, "").replace(/\.exe$/i, "").toLowerCase();
  return SHELLS.has(base);
}

export function findOwnerPid(ppid: number, read: ReadProcess): number {
  let pid = ppid;
  try {
    for (let hop = 0; hop < MAX_HOPS; hop++) {
      const info = read(pid);
      if (!isShell(info.name)) return pid;
      pid = info.ppid;
    }
    return pid;
  } catch {
    return ppid;
  }
}

export function readProcessPosix(pid: number): ProcessInfo {
  const out = execFileSync("ps", ["-o", "ppid=,comm=", "-p", String(pid)], { encoding: "utf8", timeout: 5000 });
  return parse(out, pid);
}

// ponytail: one PowerShell start (~0.5-1 s) per hook, in the background; A4 measures it, replace only if it shows.
export function readProcessWindows(pid: number): ProcessInfo {
  const script = `$p = Get-CimInstance Win32_Process -Filter "ProcessId=${pid}"; "$($p.ParentProcessId) $($p.Name)"`;
  const out = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    encoding: "utf8",
    timeout: 15000,
    windowsHide: true,
  });
  return parse(out, pid);
}

export const readProcess: ReadProcess = process.platform === "win32" ? readProcessWindows : readProcessPosix;

function parse(out: string, pid: number): ProcessInfo {
  const match = /^\s*(\d+)\s+(.+?)\s*$/.exec(out);
  if (!match || match[1] === "0") throw new Error(`no parent found for process ${pid}`);
  return { ppid: Number(match[1]), name: match[2]! };
}
