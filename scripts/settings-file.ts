// The folder's .claude/settings.local.json: the agent's key and id in `env`, and optionally the read-only
// Inbots tools in `permissions.allow`. Everything else in the file is the user's and is kept as is.
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { AGENT_ID, AGENT_KEY } from "./env-names.ts";

export const SETTINGS_PATH = join(".claude", "settings.local.json");
const TMP_SUFFIX = ".inbots-tmp";

const TOOL_PREFIX = "mcp__plugin_inbots_inbots__";
export const READ_ONLY_TOOLS: readonly string[] = [
  "check_inbox",
  "read_message",
  "read_thread",
  "list_task",
  "get_task_context",
  "get_work",
  "list_work",
  "list_agents",
  "list_threads",
  "get_context_entry",
].map((tool) => TOOL_PREFIX + tool);

export type Settings = Record<string, unknown>;

export class SettingsUnreadable extends Error {
  constructor(path: string) {
    // Never the content: it may hold a key.
    super(`${path} isn't valid JSON, so Inbots won't change it. Fix or remove it, then try again.`);
    this.name = "SettingsUnreadable";
  }
}

export function readSettings(dir: string): Settings {
  const path = join(dir, SETTINGS_PATH);
  if (!existsSync(path)) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new SettingsUnreadable(path);
  }
  if (!isObject(parsed)) throw new SettingsUnreadable(path);
  return parsed;
}

export function agentIdIn(settings: Settings): string | undefined {
  const env = settings.env;
  if (!isObject(env)) return undefined;
  const id = env[AGENT_ID];
  return typeof id === "string" && id !== "" ? id : undefined;
}

export function setAgent(settings: Settings, agentId: string, key: string, allowTools: boolean): Settings {
  const next = structuredClone(settings);
  next.env = { ...(isObject(next.env) ? next.env : {}), [AGENT_KEY]: key, [AGENT_ID]: agentId };
  if (allowTools) {
    const permissions = isObject(next.permissions) ? next.permissions : {};
    const allow = Array.isArray(permissions.allow) ? permissions.allow : [];
    permissions.allow = [...allow, ...READ_ONLY_TOOLS.filter((tool) => !allow.includes(tool))];
    next.permissions = permissions;
  }
  return next;
}

export function clearAgent(settings: Settings): Settings {
  const next = structuredClone(settings);
  if (isObject(next.env)) {
    delete next.env[AGENT_KEY];
    delete next.env[AGENT_ID];
    if (Object.keys(next.env).length === 0) delete next.env;
  }
  const permissions = next.permissions;
  if (isObject(permissions) && Array.isArray(permissions.allow)) {
    const before: unknown[] = permissions.allow;
    const after = before.filter((rule) => !READ_ONLY_TOOLS.includes(rule as string));
    permissions.allow = after;
    // Prune only what we emptied, never a structure the user left empty.
    if (after.length === 0 && before.length > 0) {
      delete permissions.allow;
      if (Object.keys(permissions).length === 0) delete next.permissions;
    }
  }
  return next;
}

// Writes the new settings next to the real file. The real file changes only on commitSettings.
export function stageSettings(dir: string, settings: Settings): void {
  const tmp = join(dir, SETTINGS_PATH + TMP_SUFFIX);
  mkdirSync(dirname(tmp), { recursive: true });
  // A tmp left by a crash may have a looser mode; "wx" only creates, so 0o600 always applies.
  rmSync(tmp, { force: true });
  writeFileSync(tmp, JSON.stringify(settings, null, 2) + "\n", { mode: 0o600, flag: "wx" });
}

export function commitSettings(dir: string): void {
  const path = join(dir, SETTINGS_PATH);
  renameSync(path + TMP_SUFFIX, path);
  if (process.platform !== "win32") chmodSync(path, 0o600);
}

export function discardSettings(dir: string): void {
  rmSync(join(dir, SETTINGS_PATH + TMP_SUFFIX), { force: true });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
