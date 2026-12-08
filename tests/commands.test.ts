import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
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

test("allowed-tools name only main.mjs flows, run from the plugin root", () => {
  for (const name of files) {
    const tools = frontmatter(read(name))["allowed-tools"] ?? "";
    for (const tool of tools.split(/,\s*/).filter(Boolean)) assert.match(tool, /^Bash\(node "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/main\.mjs" [a-z]+:\*\)$/, `${name}: ${tool}`);
  }
});

test("no bare `inbots` command and no `!` shortcut, which the VS Code panel lacks", () => {
  for (const name of files) {
    const text = read(name);
    assert.doesNotMatch(text, /`inbots /, name);
    assert.doesNotMatch(text, /^\s*!/m, name);
  }
});

test("every pinned CLI version in the commands and the README is package.json's", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  for (const [name, text] of [...files.map((name) => [name, read(name)]), ["README.md", readme]]) {
    for (const [, version] of text!.matchAll(/@inbots\/cli@([0-9][^\s`]*)/g)) assert.equal(version, pin, name);
  }
});

test("every flow the commands run is one dispatch knows", async () => {
  const known = ["connect", "create", "disconnect", "workspaces", "agents", "status", "note"];
  for (const name of files) {
    for (const [, flow] of read(name).matchAll(/scripts\/main\.mjs\" ([a-z]+)/g)) assert.ok(known.includes(flow!), `${name}: ${flow}`);
  }
});

test("every main.mjs the commands run is the plugin's, by its root", () => {
  for (const name of files) {
    for (const [line] of read(name).matchAll(/^.*main\.mjs.*$/gm)) assert.match(line, /node "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/main\.mjs"/, `${name}: ${line}`);
  }
});

test("bin/ stays empty: claude.ai refuses plugins with files there", () => {
  assert.equal(existsSync(new URL("../bin", import.meta.url)), false);
});

test("connect.md uses an agent id from $ARGUMENTS before asking about workspaces", () => {
  const text = read("connect.md");
  assert.ok(text.indexOf("$ARGUMENTS") < text.indexOf("1. Run"), "the $ARGUMENTS rule comes before step 1");
});

test("connect, create and disconnect ask with AskUserQuestion in the command's own turn, with a text fallback", () => {
  for (const name of ["connect", "create"]) {
    const text = read(`${name}.md`);
    assert.match(text, /AskUserQuestion tool, in this same turn/, name);
    assert.match(text, /If that tool isn't available, ask in text\./, name);
  }
  const disconnect = read("disconnect.md");
  assert.match(disconnect, /AskUserQuestion tool in this same turn/);
  assert.match(read("create.md"), /"No description"/);
});

test("the sign-in hint in connect and create is terminal only, with no `!` alternative", () => {
  for (const name of ["connect.md", "create.md"]) {
    assert.match(read(name), /auth login` in a terminal[\s\S]*?never offer to run it in this session or with a `!` prefix\. Stop here\./, name);
  }
});
