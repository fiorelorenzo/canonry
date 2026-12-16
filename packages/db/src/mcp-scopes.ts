/**
 * LOR-1246: what an assistant connected over MCP can be allowed to do, named in the design
 * ("One tool layer for the Loremaster and for MCP", Auth). `canon:read` reads a universe,
 * `canon:propose` files proposals that a human still accepts, `session:submit` hands over a
 * session transcript. None of them can accept, reject, delete, publish or change settings:
 * those are not scopes, they are not tools.
 *
 * Here rather than next to the OAuth provider's configuration because the writer of
 * `mcp_grant` (`./queries/mcp-grants.ts`) has to refuse a scope that is not on this list, and
 * the tool layer will read the same list to say which scope each tool needs.
 */
export const MCP_SCOPES = ['canon:read', 'canon:propose', 'session:submit'] as const;
export type McpScope = (typeof MCP_SCOPES)[number];

export function isMcpScope(value: string): value is McpScope {
	return (MCP_SCOPES as readonly string[]).includes(value);
}
