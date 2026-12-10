---
description: Connect this folder to one of your Inbots agents
argument-hint: "[agent id]"
disable-model-invocation: true
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/main.mjs" workspaces:*), Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/main.mjs" agents:*), Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/main.mjs" connect:*)
---

Connect this folder to an Inbots agent. Run every command below from the folder this session started in.
Never print, read or `cat` `.claude/settings.local.json`: it will hold the agent's key.

Ask every question below with the AskUserQuestion tool, in this same turn (steps 3 and 4 in one call), so the
commands below keep their permission. If that tool isn't available, ask in text.

If an agent id was given ($ARGUMENTS), use it: skip steps 1 and 2 and start at step 3. A wrong id fails in step 5,
with the CLI's reason.

1. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/main.mjs" workspaces`. It prints JSON.
   - If it exits 1 with `"reason": "not_signed_in"`, tell the user to sign in by running
     `npx @inbots/cli@0.1.2 auth login` in a terminal, then to run `/inbots:connect` again.
     Say only that: never offer to run it in this session or with a `!` prefix. Stop here.
   - On any other failure, show its message and stop.
2. If there is one workspace, use it. Otherwise ask which one. Then run
   `node "${CLAUDE_PLUGIN_ROOT}/scripts/main.mjs" agents --workspace <workspace id>` and ask which agent to connect. If the workspace has no
   agents, suggest `/inbots:create` and stop.
3. Tell the user: connecting gives the agent a new key, and its old key stops working anywhere else it is used.
   Ask whether to go on.
4. Ask whether to allow the read-only Inbots tools without a prompt each time (check the inbox, read messages
   and threads, list tasks and work, read task context). Sending, acknowledging and changing anything still ask.
5. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/main.mjs" connect --agent <agent id>`, adding `--allow-tools` if the user said yes in step 4.
   Show its output as it is.
