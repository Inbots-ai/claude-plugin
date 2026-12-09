// main.mjs mcp-headers <project dir>: the .mcp.json headersHelper. Claude Code runs it when it connects the
// plugin's MCP server, and sends the JSON object it prints as headers. It reads the folder's own key from
// .claude/settings.local.json, so the key reaches the server even when Claude Code connects before it has applied
// the folder's settings env (claude -p, prompt on stdin). With no key it prints {} and .mcp.json's static header
// applies. The output goes to Claude Code only; never print anything else, and never fail.
// ponytail: Claude Code pastes the folder path into the shell command as text, and it's the only source we have:
// CLAUDE_PROJECT_DIR isn't in the helper's env, and its cwd is the plugin root. So a folder name with `$`, a
// backtick or `"` reaches us mangled, gets {}, and falls back to the static header (and the old claude -p race). A
// crafted `$(cmd)` folder name runs cmd, but such a folder can already run commands through its own .claude hooks.
// Upgrade path: read the folder from the helper's env once Claude Code passes it there.
import { AGENT_KEY } from "./env-names.ts";
import type { Io } from "./io.ts";
import { readSettings } from "./settings-file.ts";

export async function main(args: string[], io: Io): Promise<number> {
  io.out(JSON.stringify(headersFor(args[0])));
  return 0;
}

export function headersFor(projectDir: string | undefined): Record<string, string> {
  if (projectDir === undefined || projectDir === "") return {};
  try {
    const env = readSettings(projectDir).env;
    const key = typeof env === "object" && env !== null ? (env as Record<string, unknown>)[AGENT_KEY] : undefined;
    return typeof key === "string" && key !== "" ? { Authorization: `Bearer ${key}` } : {};
  } catch {
    return {};
  }
}
