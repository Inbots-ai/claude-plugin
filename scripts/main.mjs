// The entry for bin/inbots-claude and the SessionStart note hook.
import { run } from "./dispatch.mjs";

process.exitCode = await run(process.argv.slice(2), process.versions.node);
