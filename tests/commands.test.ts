import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

const dir = new URL("../commands/", import.meta.url);
const pin = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).dependencies["@inbots/cli"];
const files = readdirSync(dir).filter((name) => name.endsWith(".md"));
const read = (name: string) => readFileSync(new URL(name, dir), "utf8");

function frontmatter(text: string): Record<string, string> {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text);
  assert.ok(match, "no frontmatter");
  return Object.fromEntries(match[1]!.split("\n").map((line) => [line.slice(0, line.indexOf(":")), line.slice(line.indexOf(":") + 1).trim()]));
}

test("connect, create and disconnect are user-only", () => {
  for (const name of ["connect.md", "create.md", "disconnect.md"]) {
    assert.equal(frontmatter(read(name))["disable-model-invocation"], "true", name);
  }
});

test("allowed-tools name only inbots-claude flows", () => {
  for (const name of files) {
    const tools = frontmatter(read(name))["allowed-tools"] ?? "";
    for (const tool of tools.split(/,\s*/).filter(Boolean)) assert.match(tool, /^Bash\(inbots-claude [a-z]+:\*\)$/, `${name}: ${tool}`);
  }
});

test("no bare `inbots` command and no `!` shortcut, which the VS Code panel lacks", () => {
  for (const name of files) {
    const text = read(name);
    assert.doesNotMatch(text, /`inbots /, name);
    assert.doesNotMatch(text, /^\s*!/m, name);
  }
});

test("every pinned CLI version in the commands is package.json's", () => {
  for (const name of files) {
    for (const [, version] of read(name).matchAll(/@inbots\/cli@([0-9][^\s`]*)/g)) assert.equal(version, pin, name);
  }
});

test("every inbots-claude flow the commands run is one dispatch knows", async () => {
  const known = ["connect", "create", "disconnect", "workspaces", "agents", "status", "note"];
  for (const name of files) {
    for (const [, flow] of read(name).matchAll(/inbots-claude ([a-z]+)/g)) assert.ok(known.includes(flow!), `${name}: ${flow}`);
  }
});
