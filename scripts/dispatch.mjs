// Picks the flow for `main.mjs <flow> …`. Old syntax and a single import that is itself old syntax, so an
// older Node can still print why it can't run; the .ts flows load only after the version check.
import { requireNode } from "./node-version.mjs";

var FLOWS = {
  connect: "connect",
  create: "create",
  disconnect: "disconnect",
  workspaces: "lookup",
  agents: "lookup",
  status: "status",
  note: "note",
  "mcp-headers": "mcp-headers",
};
var USAGE = "Usage: main.mjs connect | create | disconnect | workspaces | agents | status | note | mcp-headers";

/**
 * Drops only Node's type-stripping ExperimentalWarning (Node 24.0–24.12), which the commands' runs don't silence with
 * a flag. Every other warning is printed as usual.
 * @param {Error} warning
 * @returns {boolean}
 */
export function isTypeStrippingWarning(warning) {
  return warning.name === "ExperimentalWarning" && /type stripping/i.test(warning.message);
}

/**
 * @param {string[]} argv
 * @param {string} nodeVersion
 * @returns {Promise<number>}
 */
export async function run(argv, nodeVersion) {
  var flow = argv[0];
  var file = flow !== undefined && Object.prototype.hasOwnProperty.call(FLOWS, flow) ? FLOWS[/** @type {keyof typeof FLOWS} */ (flow)] : undefined;
  if (file === undefined) {
    process.stderr.write(USAGE + "\n");
    return 2;
  }
  // The headers helper's stdout is read as JSON by Claude Code: on an old Node it sends no headers, so .mcp.json's
  // static header applies, and it says nothing.
  if (flow === "mcp-headers" && !requireNode("Inbots", nodeVersion, function () {})) {
    process.stdout.write("{}\n");
    return 0;
  }
  // The note runs on every session start, in every folder: it must never fail the hook.
  if (!requireNode("Inbots", nodeVersion)) return flow === "note" ? 0 : 1;

  var printers = process.listeners("warning");
  process.removeAllListeners("warning");
  process.on("warning", function (warning) {
    if (isTypeStrippingWarning(warning)) return;
    printers.forEach(function (print) { print.call(process, warning); });
  });

  var io = (await import("./io.ts")).defaultIo();
  var mod = await import("./" + file + ".ts");
  return mod.main(file === "lookup" ? argv : argv.slice(1), io);
}
