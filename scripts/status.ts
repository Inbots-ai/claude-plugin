// main.mjs status [--data-dir <path>]: this folder's agent, the listener, waiting events and the waiter's
// last error. The Bash tool has no CLAUDE_PLUGIN_DATA, so status.md passes it as --data-dir (Claude Code substitutes it
// there); a non-absolute value is ignored.
import { isAbsolute } from "node:path";
import { BAD_ID, eventCount, readAgentState } from "./agent-state.ts";
import { AGENT_ID } from "./env-names.ts";
import { SAFE_NAME, parseFlags, type Io } from "./io.ts";
import { CLI_MISSING, cliVersion } from "./run-cli.ts";
import { readWaiterError } from "./waiter-errors.ts";

const USAGE = "Usage: main.mjs status [--data-dir <path>]";

export async function main(args: string[], io: Io): Promise<number> {
  const flags = parseFlags(args, { "data-dir": { type: "string" } }, [], USAGE, io);
  if (!flags) return 2;
  const id = io.env[AGENT_ID];
  if (!id) {
    io.out("This folder isn't connected to an Inbots agent. Run /inbots:connect or /inbots:create.");
    return 0;
  }
  if (!SAFE_NAME.test(id)) {
    io.err(BAD_ID);
    return 1;
  }
  const state = await readAgentState(io, id);
  if (state.kind === "cli_missing") {
    io.err(CLI_MISSING);
    return 1;
  }
  if (state.kind === "unreadable") {
    io.err(`Couldn't read this machine's Inbots status: ${state.why}.`);
    return 1;
  }
  const pin = cliVersion();
  const setup = `In a terminal run: npx @inbots/cli@${pin} agent setup --agent ${id}`;
  if (state.kind === "not_set_up") io.out(`Agent:     ${id}, not set up on this machine. ${setup}`);
  else if (state.kind === "damaged") io.out(`Agent:     ${id}, settings damaged. ${setup}`);
  else {
    io.out(`Agent:     ${state.name} (${id}), workspace ${state.workspace}`);
    io.out(`Listener:  ${state.listener ? "running" : `not running. Start it in a terminal: npx @inbots/cli@${pin} listen --url <your public URL>`}`);
    io.out(`Waiting:   ${eventCount(state.waiting)} on this machine`);
  }
  io.out(`Waiter:    ${waiterLine(dataDir(flags["data-dir"] as string | undefined, io), id)}`);
  return 0;
}

function dataDir(flag: string | undefined, io: Io): string | undefined {
  if (flag !== undefined && isAbsolute(flag)) return flag;
  return io.env.CLAUDE_PLUGIN_DATA || undefined;
}

function waiterLine(dir: string | undefined, id: string): string {
  if (dir === undefined) return "errors can't be read here; they show at the next session start";
  const failed = readWaiterError(dir, id);
  return failed ? `failed at ${failed.at}: ${failed.headline}` : "no errors";
}
