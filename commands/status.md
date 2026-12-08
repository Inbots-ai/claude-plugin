---
description: Show this folder's Inbots agent, the listener, waiting events and the mail waiter's last error
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/main.mjs" status:*)
---

Run this command with the Bash tool, exactly as written:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/main.mjs" status --data-dir "${CLAUDE_PLUGIN_DATA}"
```

Show its output to the user as it is. If it suggests a terminal command, tell the user to run it themselves in a
terminal. Never print, read or cat `.claude/settings.local.json`.
