// Runs the plugin's pinned Inbots CLI. Its stdout can hold a new agent key, so it is returned to the caller
// and never printed or logged here. stderr goes straight to the user, unless the caller captures it: the CLI's
// stderr is written for someone running it by hand, which is wrong after a successful connect or create.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// The waiter (A2) imports only this: it streams and kills its own child.
export const CLI_PATH = fileURLToPath(new URL("../node_modules/@inbots/cli/dist/inbots.js", import.meta.url));

// The pinned version, for the `npx @inbots/cli@<version> …` lines the user runs in a terminal.
export function cliVersion(): string {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  return pkg.dependencies["@inbots/cli"];
}

export const CLI_MISSING = "The plugin's Inbots CLI isn't installed. Reinstall the Inbots plugin.";

export class CliMissing extends Error {
  constructor() {
    super(CLI_MISSING);
    this.name = "CliMissing";
  }
}

export type CliResult = { code: number; stdout: string; stderr: string };

export function runCli(
  args: string[],
  opts: { cliPath?: string; cwd?: string; env?: NodeJS.ProcessEnv; stderr?: "inherit" | "capture" } = {},
): Promise<CliResult> {
  const cliPath = opts.cliPath ?? CLI_PATH;
  if (!existsSync(cliPath)) return Promise.reject(new CliMissing());

  return new Promise((resolve, reject) => {
    // No shell: arguments reach the CLI as given, on every OS. The key travels in env, never argv.
    const child = spawn(process.execPath, [cliPath, ...args], {
      cwd: opts.cwd,
      env: opts.env ?? process.env,
      stdio: ["ignore", "pipe", opts.stderr === "capture" ? "pipe" : "inherit"],
      shell: false,
    });
    const chunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    child.stdout!.on("data", (chunk: Buffer) => chunks.push(chunk));
    child.stderr?.on("data", (chunk: Buffer) => errChunks.push(chunk));
    child.on("error", reject);
    child.on("close", (code) => {
      // A signal leaves code null: report it as a failure.
      resolve({ code: code ?? 1, stdout: Buffer.concat(chunks).toString("utf8"), stderr: Buffer.concat(errChunks).toString("utf8") });
    });
  });
}
