// The names the plugin's scripts, hooks and .mcp.json agree on. .mcp.json can't import this, so a test
// checks that its Authorization header names AGENT_KEY and that TOOL_PREFIX matches its server key.
export const AGENT_KEY = "INBOTS_AGENT_KEY";
export const AGENT_ID = "INBOTS_AGENT_ID";
// Claude Code names a plugin's MCP tools mcp__plugin_<plugin>_<server>__<tool>.
export const TOOL_PREFIX = "mcp__plugin_inbots_inbots__";
