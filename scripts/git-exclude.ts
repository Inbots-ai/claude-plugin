// Keeps the settings file, which holds the agent key, out of git: adds it to the repo's local exclude file
// (never committed) unless git already ignores it.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

export type IgnoreResult = "ignored" | "added" | "not-a-repo" | "no-git";

const PATTERN = ".claude/settings.local.json";

export function ensureIgnored(dir: string): IgnoreResult {
  const inside = git(dir, ["rev-parse", "--is-inside-work-tree"]);
  if (inside === "no-git") return "no-git";
  if (inside.status !== 0) return "not-a-repo";

  const check = git(dir, ["check-ignore", "-q", ".claude/settings.local.json"]);
  if (check !== "no-git" && check.status === 0) return "ignored";

  // The exclude file is read from the repo root, so a folder below it needs its own path in the line.
  const prefix = git(dir, ["rev-parse", "--show-prefix"]);
  // In a linked worktree this is the common dir's exclude, shared by all worktrees; the line suits each of them.
  const where = git(dir, ["rev-parse", "--git-path", "info/exclude"]);
  if (prefix === "no-git" || prefix.status !== 0 || where === "no-git" || where.status !== 0) return "not-a-repo";
  const line = "/" + escapeGlob(prefix.stdout.trim()) + PATTERN;
  const excludePath = resolve(dir, where.stdout.trim());
  mkdirSync(dirname(excludePath), { recursive: true });
  const current = existsSync(excludePath) ? readFileSync(excludePath, "utf8") : "";
  const lead = current === "" || current.endsWith("\n") ? "" : "\n";
  appendFileSync(excludePath, `${lead}${line}\n`);
  return "added";
}

// A folder named like a glob (`a*`, `[x]`) must match only itself.
function escapeGlob(path: string): string {
  return path.replace(/[\\*?[]/g, "\\$&");
}

function git(cwd: string, args: string[]): { status: number | null; stdout: string } | "no-git" {
  const result = spawnSync("git", args, { cwd, encoding: "utf8", shell: false });
  if (result.error) {
    if ((result.error as NodeJS.ErrnoException).code === "ENOENT") return "no-git";
    throw result.error;
  }
  return { status: result.status, stdout: result.stdout };
}
