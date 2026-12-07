// A stand-in for the Inbots CLI in unit tests. FAKE_CLI_SCENARIO names a JSON file mapping the command words
// ("agent setup", "listen status", …) to { stdout?, stderr?, code }. "agent setup --new-key" prints the fake key
// alone. Each call appends { argv, hasKey } to FAKE_CLI_LOG: whether INBOTS_AGENT_KEY was set, never its value.
import { appendFileSync, readFileSync } from "node:fs";

const FAKE_KEY = "ink_FAKE_9f2k7q";
const argv = process.argv.slice(2);
const command = argv.slice(0, 2).join(" ");

if (process.env.FAKE_CLI_LOG) {
  const hasKey = Boolean(process.env.INBOTS_AGENT_KEY);
  appendFileSync(process.env.FAKE_CLI_LOG, JSON.stringify({ argv, hasKey }) + "\n");
}

const scenario = process.env.FAKE_CLI_SCENARIO ? JSON.parse(readFileSync(process.env.FAKE_CLI_SCENARIO, "utf8")) : {};
const entry = scenario[command];

if (entry === undefined) {
  process.stderr.write(`fake-cli: no scenario for "${command}"\n`);
  process.exit(2);
}
if (command === "agent setup" && argv.includes("--new-key") && (entry.code ?? 0) === 0) {
  process.stdout.write(FAKE_KEY + "\n");
} else if (entry.stdout !== undefined) {
  process.stdout.write(typeof entry.stdout === "string" ? entry.stdout : JSON.stringify(entry.stdout) + "\n");
}
if (entry.stderr) process.stderr.write(entry.stderr);
process.exit(entry.code ?? 0);
