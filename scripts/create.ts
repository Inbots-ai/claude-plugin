// main.mjs create --name <n> --workspace <id> [--description <d>] [--allow-tools]: makes a new agent on
// Inbots and connects this folder to it. The key goes from the CLI's JSON into the settings file, never printed.
import { cliFailed, listenerLine, prepareFolder, printCliError, printConnected, save } from "./connect.ts";
import { parseFlags, type Io } from "./io.ts";
import { cliVersion, runCli } from "./run-cli.ts";
import { discardSettings, setAgent } from "./settings-file.ts";

const USAGE = "Usage: main.mjs create --name <name> --workspace <id> [--description <text>] [--allow-tools]";

export async function main(args: string[], io: Io): Promise<number> {
  const flags = parseFlags(
    args,
    { name: { type: "string" }, workspace: { type: "string" }, description: { type: "string" }, "allow-tools": { type: "boolean" } },
    ["name", "workspace"],
    USAGE,
    io,
  );
  if (!flags) return 2;
  const allowTools = flags["allow-tools"] === true;

  const prepared = prepareFolder(io, allowTools);
  if (typeof prepared === "number") return prepared;

  const createArgs = ["agent", "create", "--name", flags.name as string, "--workspace", flags.workspace as string];
  if (typeof flags.description === "string") createArgs.push("--description", flags.description);
  let created;
  try {
    created = await runCli([...createArgs, "--json"], { cliPath: io.cliPath, cwd: io.cwd, env: io.env, stderr: "capture" });
  } catch (error) {
    discardSettings(io.cwd);
    return cliFailed(io, error);
  }
  if (created.code !== 0) {
    discardSettings(io.cwd);
    printCliError(io, created.stderr);
    io.err("Nothing was created.");
    return created.code;
  }

  const agent = parseCreated(created.stdout);
  if (agent === undefined) {
    discardSettings(io.cwd);
    io.err("Inbots may have made the agent, but its answer couldn't be read. Check the dashboard; connect it with /inbots:connect.");
    return 1;
  }
  const named = `${agent.username} (${agent.id})`;
  if (!save(io, setAgent(prepared.settings, agent.id, agent.apiKey, allowTools), `Agent ${named} was made, but its key couldn't be saved`, "so connect it with /inbots:connect, which makes a new key.")) return 1;

  // Tells a running listener about the agent. The folder already works without it. Its stderr is for someone
  // running the CLI by hand, so it's dropped: the hint below covers a failure.
  const setup = await runCli(["agent", "setup", "--agent", agent.id], { cliPath: io.cliPath, cwd: io.cwd, env: io.env, stderr: "capture" }).catch(() => undefined);
  const listener = setup?.code === 0 ? await listenerLine(io, agent.id) : undefined;
  printConnected(io, `Created Inbots agent ${named} and connected ${io.cwd} to it.`, prepared.ignore, allowTools, listener);
  if (setup?.code !== 0) {
    io.out(`This machine isn't set up for ${agent.username} yet. In a terminal run: npx @inbots/cli@${cliVersion()} agent setup --agent ${agent.id}`);
  }
  return 0;
}

function parseCreated(stdout: string): { id: string; username: string; apiKey: string } | undefined {
  try {
    const parsed = JSON.parse(stdout);
    const { id, username } = parsed?.agent ?? {};
    const apiKey = parsed?.apiKey;
    if ([id, username, apiKey].every((value) => typeof value === "string" && value !== "")) return { id, username, apiKey };
  } catch {
    // falls through: unreadable
  }
  return undefined;
}
