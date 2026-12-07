// The hook entry for the mail waiter. Old syntax, so an older Node can parse it and say why it can't run.
// On an older Node it exits 0: a hook error must never wake the session.
import { requireNode } from "./node-version.mjs";

if (requireNode("the mail waiter")) {
  import("./waiter.ts").then(function (waiter) { return waiter.main(); });
} else {
  process.exit(0);
}
