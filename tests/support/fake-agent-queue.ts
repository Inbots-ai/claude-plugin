// Smoke-only: writes one agent and its queued events in ~/.inbots's layout, as InbotsCLI's folder-agent-inbox.ts
// does (main 33676dd). No CLI command queues an event without a server, so this copies the layout by hand. If the
// CLI changes it, the smoke's mail case fails in the Dependabot PR that bumps @inbots/cli: that's the point.
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";

const agentFolder = (home: string, agentId: string) => join(home, ".inbots", "agents", agentId);

export function setUpFakeAgent(home: string, agentId: string): string {
  const folder = agentFolder(home, agentId);
  for (const sub of ["queue", "seen", "tmp", "taken"]) mkdirSync(join(folder, sub), { recursive: true, mode: 0o700 });
  // Exactly the fields the CLI's parseAgent checks; anything else reads as damaged.
  const agent = { id: agentId, username: "smoke-bot", description: null, workspace: { id: "w_smoke", name: "Smoke" }, webhookUrl: null };
  writeFileSync(join(folder, "agent.json"), JSON.stringify(agent, null, 2), { mode: 0o600 });
  return folder;
}

// A task event: the CLI marks only message events delivered, so this needs no network and no key.
export function queueFakeTaskEvent(home: string, agentId: string): void {
  const key = `ted_${randomBytes(4).toString("hex")}`;
  const name = `${String(Date.now()).padStart(15, "0")}-000001-${randomBytes(4).toString("hex")}.${key}`;
  const body = JSON.stringify({ event: "task.updated", data: { taskEventDeliveryId: key, taskId: "t_smoke" } });
  writeFileSync(join(agentFolder(home, agentId), "queue", name), body, { mode: 0o600 });
}

export function queuedCount(home: string, agentId: string): number {
  return readdirSync(join(agentFolder(home, agentId), "queue")).length;
}
