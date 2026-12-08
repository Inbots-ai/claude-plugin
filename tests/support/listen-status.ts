// The fake CLI's answers: `listen status --json`, and the setup stderr written for someone running the CLI by hand.
export const scout = { id: "ag_1", username: "scout", workspace: { id: "ws_1", name: "Home" }, unread: 3, damaged: false };
export const running = (agents: unknown[] = [scout], damaged: unknown[] = []) => ({
  stdout: { status: "running", listener: { url: "https://x", port: 1, pid: 2, startedAt: "2026-01-01T00:00:00Z" }, activity: {}, agents, damaged },
});
export const stopped = (agents: unknown[] = [scout]) => ({ code: 1, stdout: { status: "stopped", activity: {}, agents, damaged: [] } });

// What `agent setup --new-key` prints to stderr for someone running the CLI by hand (B4 step 1).
export const HAND_RUN =
  "Set up b4-one (Testing) on this machine. Its messages wait in Inbots until a listener runs.\n\n" +
  "To start one, run:\n  inbots listen --url <your public url>\n" +
  "b4-one's old key has stopped working. Copy this new key now: Inbots shows it only once. Put it in the agent's MCP settings as its API key.\n";
