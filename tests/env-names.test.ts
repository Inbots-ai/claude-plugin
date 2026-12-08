import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { AGENT_KEY } from "../scripts/env-names.ts";

test(".mcp.json sends the key from the env var the scripts write", () => {
  const mcp = JSON.parse(readFileSync(new URL("../.mcp.json", import.meta.url), "utf8"));
  assert.equal(mcp.mcpServers.inbots.headers.Authorization, `Bearer \${${AGENT_KEY}:-}`);
});
