/** How long one MCP tool call may wait. A module of its own: the guide's words, the tools and the commands all name these. */

/** The longest one MCP tool call waits for something to move: under the 60 s a client commonly waits for one call. */
export const MCP_CALL_WAIT_S = 50;
/**
 * The longest one rightnow_run call waits when its timeout asks for more than MCP_CALL_WAIT_S: ten minutes, for a host
 * that lets one tool call run that long. An hour's wait is then six calls, not seventy-two. It is also how long an agent
 * waits in all before it ends its turn.
 */
export const MCP_RUN_WAIT_MAX_S = 600;
