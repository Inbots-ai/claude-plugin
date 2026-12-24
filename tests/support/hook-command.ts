// Smoke-only: runs the plugin's real hook commands, read from hooks.json, through a shell as Claude Code does.
import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const PLUGIN_ROOT = fileURLToPath(new URL("../..", import.meta.url)).replace(/[\\/]$/, "");
export const WAITER_SCRIPT = "scripts/waiter.mjs";
export const GIT_BASH = "C:\\Program Files\\Git\\bin\\bash.exe";

type Hooks = { hooks: Record<string, { hooks: { command: string }[] }[]> };
const hooks: Hooks = JSON.parse(readFileSync(new URL("../../hooks/hooks.json", import.meta.url), "utf8"));

export function hookCommands(event: "SessionStart" | "UserPromptSubmit" | "Stop"): string[] {
  return (hooks.hooks[event] ?? []).flatMap((group) => group.hooks.map((hook) => hook.command));
}

export type HookRun = { child: ChildProcess; done: Promise<{ code: number | null; stdout: string; stderr: string; ms: number }> };

// ${CLAUDE_PLUGIN_ROOT} is replaced in the text, as Claude Code does (cmd.exe wouldn't expand it), and also set in env.
export function runHook(command: string, opts: { env: NodeJS.ProcessEnv; shell?: "platform" | "git-bash" }): HookRun {
  const gitBash = opts.shell === "git-bash";
  const root = gitBash ? PLUGIN_ROOT.replace(/\\/g, "/") : PLUGIN_ROOT;
  const text = command.replaceAll("${CLAUDE_PLUGIN_ROOT}", root);
  const env = { ...opts.env, CLAUDE_PLUGIN_ROOT: root };
  const started = Date.now();
  const child = gitBash
    ? spawn(GIT_BASH, ["-c", text], { env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true })
    : spawn(text, { env, shell: true, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  let stdout = "";
  let stderr = "";
  child.stdout!.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
  child.stderr!.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
  const done = new Promise<{ code: number | null; stdout: string; stderr: string; ms: number }>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr, ms: Date.now() - started }));
  });
  return { child, done };
}
