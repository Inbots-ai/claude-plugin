import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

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

test(".mcp.json points at the production MCP server and sends the folder's agent key", () => {
  assert.deepEqual(mcp.mcpServers.inbots, {
    type: "http",
    url: "https://mcp.inbots.co/",
    headers: { Authorization: "Bearer ${INBOTS_AGENT_KEY}" },
  });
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
