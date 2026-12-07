// Points runCli at tests/fake-cli.mjs with a scenario, and reads back what the fake was called with.
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const FAKE_KEY = "ink_FAKE_9f2k7q"; // the same literal as fake-cli.mjs
export const FAKE_CLI = fileURLToPath(new URL("../fake-cli.mjs", import.meta.url));

export type ScenarioEntry = { stdout?: unknown; stderr?: string; code?: number };

export function withScenario(entries: Record<string, ScenarioEntry>): { env: NodeJS.ProcessEnv; log: string } {
  const dir = mkdtempSync(join(tmpdir(), "inbots-fake-cli-"));
  const scenario = join(dir, "scenario.json");
  const log = join(dir, "calls.log");
  writeFileSync(scenario, JSON.stringify(entries));
  return { env: { ...process.env, FAKE_CLI_SCENARIO: scenario, FAKE_CLI_LOG: log }, log };
}

export function callsIn(log: string): { argv: string[]; hasKey: boolean }[] {
  if (!existsSync(log)) return [];
  return readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
}
