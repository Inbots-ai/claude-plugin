import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { acquireLock, claimWaitSlot, readLock, releaseLock, releaseWaitSlot } from "../scripts/waiter-lock.ts";

const dir = () => join(mkdtempSync(join(tmpdir(), "inbots-lock-")), "locks");
const all = () => true;

test("acquire, then the same process, then another process", () => {
  const d = dir();
  assert.equal(acquireLock(d, "a", { pid: 1, ownerPid: 10 }, all), "acquired");
  assert.deepEqual(readLock(d, "a"), { pid: 1, ownerPid: 10 });
  assert.equal(acquireLock(d, "a", { pid: 2, ownerPid: 10 }, all), "same_process");
  assert.equal(acquireLock(d, "a", { pid: 3, ownerPid: 20 }, all), "other_process");
  assert.deepEqual(readdirSync(d), ["a.lock"]); // no tmp files left
});

test("a dead holder, or a live holder whose owner is dead, is stale and taken over", () => {
  const d = dir();
  acquireLock(d, "a", { pid: 1, ownerPid: 10 }, all);
  assert.equal(acquireLock(d, "a", { pid: 2, ownerPid: 20 }, (pid) => pid !== 1), "acquired");
  assert.equal(acquireLock(d, "a", { pid: 3, ownerPid: 30 }, (pid) => pid !== 20), "acquired");
  assert.deepEqual(readLock(d, "a"), { pid: 3, ownerPid: 30 });
});

test("a garbage or half-written lock file is taken over", () => {
  const d = dir();
  mkdirSync(d, { recursive: true });
  for (const junk of ["", "{\"pid\":", "[]", "{\"pid\":-1,\"ownerPid\":2}"]) {
    writeFileSync(join(d, "a.lock"), junk);
    assert.equal(acquireLock(d, "a", { pid: 5, ownerPid: 50 }, all), "acquired");
    releaseLock(d, "a", 5);
  }
});

test("release leaves another pid's lock alone", () => {
  const d = dir();
  acquireLock(d, "a", { pid: 1, ownerPid: 10 }, all);
  releaseLock(d, "a", 2);
  assert.deepEqual(readLock(d, "a"), { pid: 1, ownerPid: 10 });
  releaseLock(d, "a", 1);
  assert.equal(readLock(d, "a"), undefined);
});

test("agents have separate locks", () => {
  const d = dir();
  assert.equal(acquireLock(d, "a", { pid: 1, ownerPid: 10 }, all), "acquired");
  assert.equal(acquireLock(d, "b", { pid: 2, ownerPid: 20 }, all), "acquired");
});

test("many acquires at once: exactly one wins", async () => {
  const d = dir();
  const results = await Promise.all(
    Array.from({ length: 20 }, (_, i) => Promise.resolve().then(() => acquireLock(d, "a", { pid: 100 + i, ownerPid: 1000 + i }, all))),
  );
  assert.equal(results.filter((r) => r === "acquired").length, 1);
});

test("wait slot: one per owner; a dead holder's slot is replaced; release only our own", () => {
  const d = dir();
  assert.equal(claimWaitSlot(d, "a", 10, 1, all), true);
  assert.equal(claimWaitSlot(d, "a", 10, 2, all), false);
  assert.equal(claimWaitSlot(d, "a", 11, 3, all), true); // another owner has its own slot
  assert.equal(claimWaitSlot(d, "a", 10, 4, (pid) => pid !== 1), true);
  releaseWaitSlot(d, "a", 10, 1);
  assert.equal(claimWaitSlot(d, "a", 10, 5, all), false); // 4 still holds it
  releaseWaitSlot(d, "a", 10, 4);
  assert.equal(claimWaitSlot(d, "a", 10, 5, all), true);
});
