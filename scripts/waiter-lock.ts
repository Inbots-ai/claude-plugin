// One waiter per agent: the lock is `<dir>/<agentId>.lock` holding {pid, ownerPid}. A second session on the same
// agent queues one waiter per Claude Code process in `<dir>/<agentId>.wait-<ownerPid>` holding {pid}, so its
// waiters don't pile up one per turn.
import { linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type LockHolder = { pid: number; ownerPid: number };
export type IsAlive = (pid: number) => boolean;
export type LockResult = "acquired" | "same_process" | "other_process";

const lockPath = (dir: string, agentId: string) => join(dir, `${agentId}.lock`);
const slotPath = (dir: string, agentId: string, ownerPid: number) => join(dir, `${agentId}.wait-${ownerPid}`);

export function readLock(dir: string, agentId: string): LockHolder | undefined {
  const held = readJson(lockPath(dir, agentId));
  return held !== undefined && isPid(held.pid) && isPid(held.ownerPid) ? { pid: held.pid, ownerPid: held.ownerPid } : undefined;
}

export function acquireLock(dir: string, agentId: string, me: LockHolder, isAlive: IsAlive): LockResult {
  const holder = claim(lockPath(dir, agentId), me, (held) => {
    // Stale when the waiter is dead, or its Claude Code process is (a crash leaves an orphan that exits on its own).
    if (!isPid(held.pid) || !isPid(held.ownerPid) || !isAlive(held.pid) || !isAlive(held.ownerPid)) return undefined;
    return held as LockHolder;
  });
  if (holder === undefined) return "acquired";
  return holder.ownerPid === me.ownerPid ? "same_process" : "other_process";
}

export function releaseLock(dir: string, agentId: string, pid: number): void {
  release(lockPath(dir, agentId), pid);
}

// True when this waiter now holds its owner's wait slot; false when a live waiter already does.
export function claimWaitSlot(dir: string, agentId: string, ownerPid: number, pid: number, isAlive: IsAlive): boolean {
  const holder = claim(slotPath(dir, agentId, ownerPid), { pid }, (held) => (isPid(held.pid) && isAlive(held.pid) ? held : undefined));
  return holder === undefined;
}

export function releaseWaitSlot(dir: string, agentId: string, ownerPid: number, pid: number): void {
  release(slotPath(dir, agentId, ownerPid), pid);
}

// Creates `path` holding `content`, atomically: the content is written to a tmp file and hard-linked into place,
// so a reader never sees a half-written file and two creators can't both win. Returns undefined when we hold it,
// else the live holder. A stale or unreadable file is removed and the claim retried once.
// ponytail: two waiters that find the same stale file at once can both remove it; the worst case is two waiters for
// one agent (a double wake, never lost mail). Add a rename-and-verify step if that ever shows up.
function claim<T>(path: string, content: { pid: number }, live: (held: Record<string, unknown>) => T | undefined): T | undefined {
  mkdirSync(join(path, ".."), { recursive: true });
  const tmp = `${path}.${content.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(content));
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        linkSync(tmp, path);
        return undefined;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
      const held = readJson(path);
      const holder = held === undefined ? undefined : live(held);
      if (holder !== undefined) return holder;
      rmSync(path, { force: true });
    }
    // Lost the race twice: someone else is creating it right now. Report it as held by them.
    const held = readJson(path);
    return (held === undefined ? undefined : live(held)) ?? ({ pid: -1, ownerPid: -1 } as T);
  } finally {
    rmSync(tmp, { force: true });
  }
}

function release(path: string, pid: number): void {
  if (readJson(path)?.pid === pid) rmSync(path, { force: true });
}

function readJson(path: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

function isPid(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) > 0;
}
