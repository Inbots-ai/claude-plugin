// The entry for bin/main.mjs and the SessionStart note hook.
import { run } from "./dispatch.mjs";

process.exitCode = await run(process.argv.slice(2), process.versions.node);
