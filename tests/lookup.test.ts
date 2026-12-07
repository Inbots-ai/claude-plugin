import assert from "node:assert/strict";
import { test } from "node:test";
import { main } from "../scripts/lookup.ts";
import { callsIn } from "./support/fake-cli.ts";
import { runFlow } from "./support/flow.ts";

test("workspaces and agents pass the CLI's JSON and exit code through", async () => {
  const workspaces = await runFlow(main, ["workspaces"], { scenario: { "workspace list": { stdout: [{ id: "ws_1" }] } } });
  assert.equal(workspaces.code, 0);
  assert.deepEqual(JSON.parse(workspaces.out.join("\n")), [{ id: "ws_1" }]);
  assert.deepEqual(callsIn(workspaces.log)[0]?.argv, ["workspace", "list", "--json"]);

  const agents = await runFlow(main, ["agents", "--workspace", "ws_1"], { scenario: { "agent list": { stdout: [] } } });
  assert.equal(agents.code, 0);
  assert.deepEqual(callsIn(agents.log)[0]?.argv, ["agent", "list", "--workspace", "ws_1", "--json"]);
});

test("not signed in → 1 with the CLI's JSON", async () => {
  const result = await runFlow(main, ["workspaces"], {
    scenario: { "workspace list": { code: 1, stdout: { reason: "not_signed_in" } } },
  });
  assert.equal(result.code, 1);
  assert.equal(JSON.parse(result.out.join("\n")).reason, "not_signed_in");
});

test("anything else → 2, no CLI call", async () => {
  for (const args of [["agents"], ["agents", "--workspace", "a b"], ["workspaces", "--json"], ["agent", "create"], []]) {
    const result = await runFlow(main, args, { scenario: {} });
    assert.equal(result.code, 2, args.join(" "));
    assert.equal(callsIn(result.log).length, 0);
  }
});
