import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { ensureIgnored } from "../scripts/git-exclude.ts";

// Claude Code often adds this file to the user's global excludes, so isolate git from the machine's config.
const isolated = mkdtempSync(join(tmpdir(), "inbots-gitconfig-"));
writeFileSync(join(isolated, "gitconfig"), "");
process.env.GIT_CONFIG_GLOBAL = join(isolated, "gitconfig");
process.env.GIT_CONFIG_NOSYSTEM = "1";
process.env.XDG_CONFIG_HOME = isolated;

const hasGit = !spawnSync("git", ["--version"]).error;
const skip = hasGit ? false : "git isn't on this runner";

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function repo(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "inbots-git-")));
  git(dir, "init", "-q");
  return dir;
}

function excludeOf(dir: string): string {
  return resolve(dir, git(dir, "rev-parse", "--git-path", "info/exclude"));
}

function ignored(dir: string): boolean {
  return spawnSync("git", ["check-ignore", "-q", ".claude/settings.local.json"], { cwd: dir }).status === 0;
}

test("adds the line once, then reports it ignored", { skip }, () => {
  const dir = repo();
  assert.equal(ensureIgnored(dir), "added");
  assert.equal(ensureIgnored(dir), "ignored");
  assert.ok(ignored(dir));
  const lines = readFileSync(excludeOf(dir), "utf8").split("\n");
  assert.equal(lines.filter((line) => line === "/.claude/settings.local.json").length, 1);
});

test("an existing .gitignore rule counts, and the exclude file is left alone", { skip }, () => {
  const dir = repo();
  writeFileSync(join(dir, ".gitignore"), ".claude/\n");
  const before = readFileSync(excludeOf(dir), "utf8");
  assert.equal(ensureIgnored(dir), "ignored");
  assert.equal(readFileSync(excludeOf(dir), "utf8"), before);
});

test("a global excludes rule counts too (Claude Code often adds one)", { skip }, () => {
  const dir = repo();
  const globalIgnore = join(isolated, "global-ignore");
  writeFileSync(globalIgnore, "**/.claude/settings.local.json\n");
  process.env.GIT_CONFIG_GLOBAL = join(isolated, "gitconfig-with-excludes");
  writeFileSync(process.env.GIT_CONFIG_GLOBAL, `[core]\n\texcludesFile = ${globalIgnore.replaceAll("\\", "/")}\n`);
  try {
    assert.equal(ensureIgnored(dir), "ignored");
  } finally {
    process.env.GIT_CONFIG_GLOBAL = join(isolated, "gitconfig");
  }
});

test("an exclude file with no final newline still gets the line on its own", { skip }, () => {
  const dir = repo();
  writeFileSync(excludeOf(dir), "*.log");
  assert.equal(ensureIgnored(dir), "added");
  assert.equal(readFileSync(excludeOf(dir), "utf8"), "*.log\n/.claude/settings.local.json\n");
  assert.ok(ignored(dir));
});

test("a linked worktree: the exclude git reports gets the line, and it's ignored from inside", { skip }, () => {
  const main = repo();
  git(main, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "init");
  const tree = join(realpathSync(mkdtempSync(join(tmpdir(), "inbots-wt-"))), "wt");
  git(main, "worktree", "add", "-q", tree);
  assert.equal(ensureIgnored(tree), "added");
  assert.match(readFileSync(excludeOf(tree), "utf8"), /^\/\.claude\/settings\.local\.json$/m);
  assert.ok(ignored(tree));
});

test("a folder below the repo root gets a line for its own path", { skip }, () => {
  const root = repo();
  const sub = join(root, "packages", "x");
  mkdirSync(sub, { recursive: true });
  assert.equal(ensureIgnored(sub), "added");
  assert.match(readFileSync(excludeOf(root), "utf8"), /^\/packages\/x\/\.claude\/settings\.local\.json$/m);
  assert.ok(ignored(sub));
  assert.ok(!ignored(root), "the root's own .claude stays as it was");
  assert.equal(ensureIgnored(sub), "ignored");
});

test("a folder named like a glob matches only itself", { skip }, () => {
  const root = repo();
  // `[x]` is a valid folder name on every OS (Windows forbids `*` and `?`); unescaped it would match `x`.
  const sub = join(root, "[x]");
  const sibling = join(root, "x");
  mkdirSync(sub);
  mkdirSync(sibling);
  assert.equal(ensureIgnored(sub), "added");
  assert.ok(ignored(sub));
  assert.ok(!ignored(sibling));
});

test("not a repo", { skip }, () => {
  const dir = mkdtempSync(join(tmpdir(), "inbots-nogit-"));
  // A temp dir inside a repo would count as one; GIT_CEILING_DIRECTORIES can't be set per call, so check first.
  if (spawnSync("git", ["rev-parse"], { cwd: dir }).status === 0) return;
  assert.equal(ensureIgnored(dir), "not-a-repo");
});

test("no git on PATH", () => {
  const dir = mkdtempSync(join(tmpdir(), "inbots-nopath-"));
  const saved = process.env.PATH;
  process.env.PATH = mkdtempSync(join(tmpdir(), "inbots-empty-"));
  try {
    assert.equal(ensureIgnored(dir), "no-git");
  } finally {
    process.env.PATH = saved;
  }
});
