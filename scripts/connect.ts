// inbots-claude connect --agent <id> [--allow-tools]: gives this folder its own Inbots agent. The agent gets a
// new key, which goes from the CLI's stdout straight into .claude/settings.local.json and is never printed.
import { AGENT_KEY } from "./env-names.ts";
import { ensureIgnored, type IgnoreResult } from "./git-exclude.ts";
import { errorCode, parseFlags, type Io } from "./io.ts";
import { CliMissing, runCli } from "./run-cli.ts";
import {
  SettingsUnreadable,
  agentIdIn,
  commitSettings,
  discardSettings,
  readSettings,
  setAgent,
  stageSettings,
  type Settings,
} from "./settings-file.ts";

const USAGE = "Usage: inbots-claude connect --agent <id> [--allow-tools]";

export async function main(args: string[], io: Io): Promise<number> {
  const flags = parseFlags(args, { agent: { type: "string" }, "allow-tools": { type: "boolean" } }, ["agent"], USAGE, io);
  if (!flags) return 2;
  const agentId = flags.agent as string;
  const allowTools = flags["allow-tools"] === true;

  const prepared = prepareFolder(io, allowTools);
  if (typeof prepared === "number") return prepared;

  let setup;
  try {
    setup = await runCli(["agent", "setup", "--agent", agentId, "--new-key"], { cliPath: io.cliPath, cwd: io.cwd, env: io.env });
  } catch (error) {
    discardSettings(io.cwd);
    return cliFailed(io, error);
  }
  if (setup.code !== 0) {
    discardSettings(io.cwd);
    // The CLI's stderr already said why, and what happened to the old key.
    io.err("Nothing changed in this folder.");
    return setup.code;
  }

  const key = setup.stdout.trim();
  if (key === "" || /\s/.test(key)) {
    discardSettings(io.cwd);
    io.err("The CLI made a new key but didn't hand it over, so the agent's old key no longer works. Run /inbots:connect again.");
    return 1;
  }
  if (!save(io, setAgent(prepared.settings, agentId, key, allowTools), "The new key couldn't be saved", "so the agent's old key no longer works. Run /inbots:connect again.")) return 1;

  printConnected(io, `Connected ${io.cwd} to Inbots agent ${agentId}.`, prepared.ignore, allowTools);
  return 0;
}

// Steps shared with create: read, refuse a connected folder, check git, and prove the folder is writable
// before anything changes on Inbots.
export function prepareFolder(io: Io, allowTools: boolean): { settings: Settings; ignore: IgnoreResult } | number {
  let settings: Settings;
  try {
    settings = readSettings(io.cwd);
  } catch (error) {
    if (!(error instanceof SettingsUnreadable)) throw error;
    io.err(error.message);
    return 1;
  }
  const existing = agentIdIn(settings);
  if (existing !== undefined) {
    io.err(`This folder is already connected to Inbots agent ${existing}. Run /inbots:disconnect first.`);
    return 1;
  }
  const env = settings.env as Record<string, unknown> | undefined;
  if (io.env[AGENT_KEY] && !env?.[AGENT_KEY]) {
    io.out(`${AGENT_KEY} is also set outside this folder (user settings); this folder's own key will take its place here.`);
  }

  let ignore: IgnoreResult;
  try {
    ignore = ensureIgnored(io.cwd);
  } catch (error) {
    io.err(`Couldn't check git for this folder: ${errorCode(error)}.`);
    return 1;
  }
  try {
    stageSettings(io.cwd, setAgent(settings, "pending", "", allowTools));
  } catch (error) {
    io.err(`Couldn't write .claude/settings.local.json in ${io.cwd}: ${errorCode(error)}.`);
    return 1;
  }
  return { settings, ignore };
}

export function save(io: Io, settings: Settings, what: string, consequence: string): boolean {
  try {
    stageSettings(io.cwd, settings);
    commitSettings(io.cwd);
    return true;
  } catch (error) {
    discardSettings(io.cwd);
    io.err(`${what} (${errorCode(error)}), ${consequence}`);
    return false;
  }
}

export function cliFailed(io: Io, error: unknown): number {
  if (!(error instanceof CliMissing)) throw error;
  io.err(error.message);
  return 1;
}

const IGNORE_LINES: Record<IgnoreResult, string> = {
  added: "Added .claude/settings.local.json to this repo's git exclude file, so the key won't be committed.",
  ignored: ".claude/settings.local.json is already ignored by git.",
  "not-a-repo": "This folder isn't in a git repo.",
  "no-git": "git isn't installed, so the file's ignore status wasn't checked.",
};

export function printConnected(io: Io, first: string, ignore: IgnoreResult, allowTools: boolean): void {
  io.out(first);
  io.out(IGNORE_LINES[ignore]);
  if (allowTools) io.out("Allowed the read-only Inbots tools without asking.");
  io.out("Restart Claude Code in this folder so the Inbots tools load.");
  io.out("Keep one Claude Code session per agent: with two, new mail wakes only one of them.");
}
