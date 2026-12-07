// inbots-claude disconnect: removes this folder's agent key and id (and our tool rules). Nothing changes on Inbots.
import { save } from "./connect.ts";
import { parseFlags, type Io } from "./io.ts";
import { SettingsUnreadable, agentIdIn, clearAgent, readSettings } from "./settings-file.ts";

export async function main(args: string[], io: Io): Promise<number> {
  if (!parseFlags(args, {}, [], "Usage: inbots-claude disconnect", io)) return 2;
  let settings;
  try {
    settings = readSettings(io.cwd);
  } catch (error) {
    if (!(error instanceof SettingsUnreadable)) throw error;
    io.err(error.message);
    return 1;
  }
  const agentId = agentIdIn(settings);
  if (agentId === undefined) {
    io.out(`${io.cwd} isn't connected to an Inbots agent.`);
    return 0;
  }
  if (!save(io, clearAgent(settings), "Couldn't update .claude/settings.local.json", "so this folder is still connected.")) return 1;
  io.out(`Disconnected ${io.cwd} from Inbots agent ${agentId}. The agent and its key still work on Inbots.`);
  io.out("Restart Claude Code here to unload the Inbots tools.");
  return 0;
}
