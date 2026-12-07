// inbots-claude workspaces | agents --workspace <id>: the two read-only lookups the commands need, through the
// pinned CLI (a global `inbots` on PATH may be another version). Not a passthrough: nothing else is accepted.
import { cliFailed } from "./connect.ts";
import { parseFlags, type Io } from "./io.ts";
import { runCli } from "./run-cli.ts";

const USAGE = "Usage: inbots-claude workspaces | inbots-claude agents --workspace <id>";

export async function main(args: string[], io: Io): Promise<number> {
  const [what, ...rest] = args;
  let cliArgs: string[];
  if (what === "workspaces" && parseFlags(rest, {}, [], USAGE, io)) {
    cliArgs = ["workspace", "list", "--json"];
  } else if (what === "agents") {
    const flags = parseFlags(rest, { workspace: { type: "string" } }, ["workspace"], USAGE, io);
    if (!flags) return 2;
    cliArgs = ["agent", "list", "--workspace", flags.workspace as string, "--json"];
  } else {
    if (what !== "workspaces") io.err(USAGE);
    return 2;
  }

  try {
    const result = await runCli(cliArgs, { cliPath: io.cliPath, cwd: io.cwd, env: io.env });
    // Names and ids only: these commands never print a key.
    if (result.stdout !== "") io.out(result.stdout.replace(/\n$/, ""));
    return result.code;
  } catch (error) {
    return cliFailed(io, error);
  }
}
