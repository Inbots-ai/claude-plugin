---
description: Create a new Inbots agent and connect this folder to it
argument-hint: "[agent name]"
disable-model-invocation: true
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/main.mjs" workspaces:*), Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/main.mjs" create:*)
---

Create a new Inbots agent for this folder. Run every command below from the folder this session started in.
Never print, read or `cat` `.claude/settings.local.json`: it will hold the agent's key.

Ask every question below with the AskUserQuestion tool, in this same turn (steps 3 and 4 in one call), so the
commands below keep their permission. If that tool isn't available, ask in text.

1. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/main.mjs" workspaces`. It prints JSON.
   - If it exits 1 with `"reason": "not_signed_in"`, tell the user to sign in by running
     `npx @inbots/cli@0.1.1 auth login` in a terminal, then to run `/inbots:create` again.
     Say only that: never offer to run it in this session or with a `!` prefix. Stop here.
   - On any other failure, show its message and stop.
2. If there is one workspace, use it. Otherwise ask which one.
3. Ask for the agent's name and an optional one-line description of what it does. In AskUserQuestion, offer
   $ARGUMENTS (if given) or this folder's name as the name option, and "No description" as the description option;
   "Other" lets the user type their own.
4. Ask whether to allow the read-only Inbots tools without a prompt each time (check the inbox, read messages
   and threads, list tasks and work, read task context). Sending, acknowledging and changing anything still ask.
5. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/main.mjs" create --name "<name>" --workspace <workspace id>`, adding `--description "<text>"` if one
   was given and `--allow-tools` if the user said yes in step 4. Show its output as it is.
