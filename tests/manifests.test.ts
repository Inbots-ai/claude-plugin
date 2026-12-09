import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { TOOL_PREFIX } from "../scripts/env-names.ts";

const json = (path: string) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
const marketplace = json(".claude-plugin/marketplace.json");
const plugin = json(".claude-plugin/plugin.json");
const mcp = json(".mcp.json");
const pkg = json("package.json");
const lock = json("package-lock.json");

test("the marketplace lists this plugin, from the repo root, under the plugin's own name", () => {
  assert.deepEqual(
    marketplace.plugins.map((entry: { name: string; source: string }) => [entry.name, entry.source]),
    [[plugin.name, "./"]],
  );
});

test("plugin.json's version is semver", () => {
  assert.match(plugin.version, /^\d+\.\d+\.\d+$/);
});

// The query string is load-bearing: Claude Code hides a plugin MCP server whose URL equals a claude.ai
// connector's URL, and hides the connector too (F2). Don't drop it.
// So is the ":-": in a folder with no agent, a bare ${INBOTS_AGENT_KEY} is sent as that literal text, which the server
// rejects (401, inbots shows as failed). ":-" sends an empty key instead, which the server accepts with no tools.
// The headersHelper reads the folder's key from its settings file when Claude Code connects: claude -p with the
// prompt on stdin connects before the folder's settings env is applied, so the static header alone sent no key.
// Its output overrides the static header; with no key in the folder it prints {} and the static header applies.
test(".mcp.json points at the production MCP server, with its own URL, and sends the folder's agent key or an empty one", () => {
  assert.deepEqual(mcp.mcpServers.inbots, {
    type: "http",
    url: "https://mcp.inbots.co/?client=claude-plugin",
    headers: { Authorization: "Bearer ${INBOTS_AGENT_KEY:-}" },
    headersHelper: 'node "${CLAUDE_PLUGIN_ROOT}/scripts/main.mjs" mcp-headers "${CLAUDE_PROJECT_DIR}"',
  });
});

test("TOOL_PREFIX is Claude Code's name for this plugin's MCP tools", () => {
  assert.deepEqual(Object.keys(mcp.mcpServers), ["inbots"]);
  assert.equal(TOOL_PREFIX, `mcp__plugin_${plugin.name}_inbots__`);
});

// Claude Code installs a plugin's packages only when every one is pinned exactly in a v2/v3 lockfile
// that matches package.json, and only without npm overrides.
test("@inbots/cli is pinned exactly, the same in package.json and the v3 lockfile; no overrides", () => {
  const pin = pkg.dependencies["@inbots/cli"];
  assert.match(pin, /^\d+\.\d+\.\d+$/);
  assert.equal(lock.lockfileVersion, 3);
  assert.equal(lock.packages["node_modules/@inbots/cli"].version, pin);
  assert.deepEqual(lock.packages[""].dependencies, pkg.dependencies);
  assert.equal(pkg.overrides, undefined);
});
