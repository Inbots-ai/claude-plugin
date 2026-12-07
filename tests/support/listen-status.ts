// `listen status --json` answers for the fake CLI.
export const scout = { id: "ag_1", username: "scout", workspace: { id: "ws_1", name: "Home" }, unread: 3, damaged: false };
export const running = (agents: unknown[] = [scout], damaged: unknown[] = []) => ({
  stdout: { status: "running", listener: { url: "https://x", port: 1, pid: 2, startedAt: "2026-01-01T00:00:00Z" }, activity: {}, agents, damaged },
});
export const stopped = (agents: unknown[] = [scout]) => ({ code: 1, stdout: { status: "stopped", activity: {}, agents, damaged: [] } });
