// The waiter's last error, one file per agent. The waiter writes it instead of waking the session; the session-start
// note and /inbots:status read it. One line: `<ISO-8601 UTC> <headline>\n`. Never a key or a message body.
// Contract agreed between A2 and B3: B3 owns this file.
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// The CLI's agent-id rule. Anything else would be a path, so it gets no file.
export const SAFE_NAME = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_HEADLINE = 200;
const LINE = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z) (.+)\n$/;

export function waiterErrorPath(dataDir: string, agentId: string): string | undefined {
  return SAFE_NAME.test(agentId) ? join(dataDir, "waiter-errors", `${agentId}.txt`) : undefined;
}

// Missing, unreadable or malformed: undefined. Never throws.
export function readWaiterError(dataDir: string, agentId: string): { at: string; headline: string } | undefined {
  const path = waiterErrorPath(dataDir, agentId);
  if (path === undefined) return undefined;
  try {
    const match = LINE.exec(readFileSync(path, "utf8"));
    return match ? { at: match[1]!, headline: match[2]! } : undefined;
  } catch {
    return undefined;
  }
}

export function writeWaiterError(dataDir: string, agentId: string, headline: string, now: Date = new Date()): void {
  const path = waiterErrorPath(dataDir, agentId);
  if (path === undefined) return;
  const flat = headline.replace(/\s+/g, " ").trim().slice(0, MAX_HEADLINE) || "unknown error";
  mkdirSync(join(dataDir, "waiter-errors"), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${now.toISOString()} ${flat}\n`);
  renameSync(tmp, path);
}

export function clearWaiterError(dataDir: string, agentId: string): void {
  const path = waiterErrorPath(dataDir, agentId);
  if (path !== undefined) rmSync(path, { force: true });
}
