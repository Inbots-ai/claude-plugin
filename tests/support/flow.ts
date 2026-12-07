// Runs a flow's main() against a temp folder and the fake CLI, capturing what it prints.
import { readFileSync, existsSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Io } from "../../scripts/io.ts";
import { FAKE_CLI, withScenario, type ScenarioEntry } from "./fake-cli.ts";

export type FlowResult = { code: number; out: string[]; err: string[]; log: string; dir: string };

export function tempFolder(): string {
  return realpathSync(mkdtempSync(join(tmpdir(), "inbots-flow-")));
}

export async function runFlow(
  main: (args: string[], io: Io) => Promise<number>,
  args: string[],
  opts: { scenario?: Record<string, ScenarioEntry>; env?: NodeJS.ProcessEnv; dir?: string; cliPath?: string } = {},
): Promise<FlowResult> {
  const dir = opts.dir ?? tempFolder();
  const { env, log } = withScenario(opts.scenario ?? {});
  delete env.INBOTS_AGENT_KEY;
  delete env.INBOTS_AGENT_ID;
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(args, {
    cwd: dir,
    env: { ...env, ...opts.env },
    out: (line) => out.push(line),
    err: (line) => err.push(line),
    cliPath: opts.cliPath ?? FAKE_CLI,
  });
  return { code, out, err, log, dir };
}

export function logText(result: FlowResult): string {
  return existsSync(result.log) ? readFileSync(result.log, "utf8") : "";
}

export function everything(result: FlowResult): string[] {
  return [...result.out, ...result.err, logText(result)];
}
