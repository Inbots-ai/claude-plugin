// What this machine knows about one agent, from `inbots listen status --json`. Shared by the note and status.
import type { Io } from "./io.ts";
import { CliMissing, runCli } from "./run-cli.ts";

export type AgentState =
  | { kind: "ok"; name: string; workspace: string; listener: boolean; waiting: number }
  | { kind: "not_set_up" }
  | { kind: "damaged" }
  | { kind: "cli_missing" }
  | { kind: "unreadable"; why: string };

type StatusJson = {
  status?: unknown;
  reason?: unknown;
  headline?: unknown;
  agents?: { id?: unknown; username?: unknown; workspace?: { name?: unknown }; unread?: unknown; damaged?: unknown }[];
  damaged?: { id?: unknown }[];
};

export async function readAgentState(io: Io, agentId: string): Promise<AgentState> {
  let result;
  try {
    // Failures come back as JSON on stdout; stderr would only be noise in the note or a command's output.
    result = await runCli(["listen", "status", "--json"], { cliPath: io.cliPath, cwd: io.cwd, env: io.env, stderr: "capture" });
  } catch (error) {
    if (error instanceof CliMissing) return { kind: "cli_missing" };
    return { kind: "unreadable", why: (error as Error).message };
  }
  // Exit 1 is "stopped" when it carries status JSON; failure JSON carries a reason instead.
  let json: StatusJson;
  try {
    json = JSON.parse(result.stdout);
  } catch {
    return { kind: "unreadable", why: `the CLI exited ${result.code} without a status` };
  }
  if (json === null || typeof json !== "object") return { kind: "unreadable", why: "the CLI's status had an unexpected shape" };
  if (typeof json.reason === "string") {
    return { kind: "unreadable", why: typeof json.headline === "string" ? json.headline.replace(/\.$/, "") : json.reason };
  }
  if ((result.code !== 0 && result.code !== 1) || !Array.isArray(json.agents)) {
    return { kind: "unreadable", why: `the CLI exited ${result.code} without a status` };
  }
  if (Array.isArray(json.damaged) && json.damaged.some((entry) => entry?.id === agentId)) return { kind: "damaged" };
  const agent = json.agents.find((entry) => entry?.id === agentId);
  if (agent === undefined) return { kind: "not_set_up" };
  if (agent.damaged === true) return { kind: "damaged" };
  return {
    kind: "ok",
    name: String(agent.username ?? agentId),
    workspace: String(agent.workspace?.name ?? "?"),
    listener: json.status === "running",
    waiting: typeof agent.unread === "number" ? agent.unread : 0,
  };
}

export const BAD_ID = "Inbots: this folder's INBOTS_AGENT_ID isn't a valid agent id. Run /inbots:disconnect, then /inbots:connect.";

// "1 event" / "3 events".
export function eventCount(n: number): string {
  return n === 1 ? "1 event" : `${n} events`;
}
