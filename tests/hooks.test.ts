import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

type Hook = { type: string; command: string; async?: boolean; asyncRewake?: boolean; timeout?: number };
const hooks: { hooks: Record<string, { hooks: Hook[] }[]> } = JSON.parse(readFileSync(new URL("../hooks/hooks.json", import.meta.url), "utf8"));

const WAITER = 'node --disable-warning=ExperimentalWarning "${CLAUDE_PLUGIN_ROOT}/scripts/waiter.mjs"';

for (const event of ["SessionStart", "UserPromptSubmit", "Stop"]) {
  test(`${event} runs the waiter: async, asyncRewake, a day's timeout`, () => {
    const waiters = (hooks.hooks[event] ?? []).flatMap((group) => group.hooks).filter((hook) => hook.command === WAITER);
    assert.deepEqual(waiters, [{ type: "command", command: WAITER, async: true, asyncRewake: true, timeout: 86400 }]);
  });
}

test("SessionStart runs the note first: synchronous, 10 seconds", () => {
  const NOTE = 'node --disable-warning=ExperimentalWarning "${CLAUDE_PLUGIN_ROOT}/scripts/main.mjs" note';
  const first = hooks.hooks.SessionStart?.[0]?.hooks;
  assert.deepEqual(first, [{ type: "command", command: NOTE, timeout: 10 }]);
});
