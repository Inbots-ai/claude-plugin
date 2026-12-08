// What a flow gets from the outside, so tests can pass a temp folder, an env and a fake CLI.
import { parseArgs } from "node:util";

export type Io = {
  cwd: string;
  env: NodeJS.ProcessEnv;
  out: (line: string) => void;
  err: (line: string) => void;
  cliPath?: string;
};

export function defaultIo(): Io {
  return {
    // CLAUDE_PROJECT_DIR is the folder Claude Code reads settings from, if the Bash tool ever gets it; Claude's
    // Bash cwd can drift into a subfolder, so the flows print the folder they act on.
    cwd: process.env.CLAUDE_PROJECT_DIR || process.cwd(),
    env: process.env,
    out: (line) => process.stdout.write(line + "\n"),
    err: (line) => process.stderr.write(line + "\n"),
  };
}

// The CLI's agent-id rule: ids passed on to the CLI, printed in commands, or used in paths.
export const SAFE_NAME = /^[A-Za-z0-9_-]{1,128}$/;

type Options = Record<string, { type: "string" | "boolean" }>;

// Parses a flow's flags. Unknown flags, missing required values or bad ids → the usage on stderr, undefined.
export function parseFlags<T extends Options>(
  args: string[],
  options: T,
  required: (keyof T & string)[],
  usage: string,
  io: Io,
): { [K in keyof T]?: T[K]["type"] extends "boolean" ? boolean : string } | undefined {
  try {
    const values: Record<string, unknown> = parseArgs({ args, options, strict: true, allowPositionals: false }).values;
    const missing = required.filter((name) => typeof values[name] !== "string" || values[name] === "");
    const badId = ["agent", "workspace"].find((name) => typeof values[name] === "string" && !SAFE_NAME.test(values[name] as string));
    if (missing.length === 0 && badId === undefined) return values as never;
    io.err(missing.length > 0 ? `Missing --${missing[0]}.` : `--${badId} must be an Inbots id.`);
  } catch (error) {
    io.err((error as Error).message);
  }
  io.err(usage);
  return undefined;
}

export function errorCode(error: unknown): string {
  return (error as NodeJS.ErrnoException)?.code ?? "an unexpected error";
}
