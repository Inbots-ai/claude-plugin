// Smoke-only: the processes whose command line holds `marker` (a fresh agent id), with their parent pid.
import { execFileSync } from "node:child_process";

export type Proc = { pid: number; ppid: number };

export function findPids(marker: string): Proc[] {
  const out =
    process.platform === "win32"
      ? execFileSync(
          "powershell.exe",
          ["-NoProfile", "-NonInteractive", "-Command", `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${marker}*' -and $_.Name -eq 'node.exe' } | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId)" }`],
          { encoding: "utf8", windowsHide: true },
        )
      : execFileSync("ps", ["-A", "-o", "pid=,ppid=,args="], { encoding: "utf8" })
          .split("\n")
          .filter((line) => line.includes(marker) && !line.includes(" ps "))
          .join("\n");
  return out
    .split("\n")
    .map((line) => /^\s*(\d+)\s+(\d+)/.exec(line))
    .filter((match) => match !== null)
    .map((match) => ({ pid: Number(match[1]), ppid: Number(match[2]) }));
}
