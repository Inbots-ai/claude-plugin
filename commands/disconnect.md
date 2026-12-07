---
description: Disconnect this folder from its Inbots agent
disable-model-invocation: true
allowed-tools: Bash(inbots-claude disconnect:*)
---

Disconnect this folder from its Inbots agent.

Tell the user what this does: it removes the agent's key and id from this folder's
`.claude/settings.local.json`. It doesn't delete the agent, and the agent's key keeps working wherever else
it is used. Ask whether to go on.

If yes, run `inbots-claude disconnect` from the folder this session started in, and show its output as it is.
