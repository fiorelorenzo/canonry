// LOR-1315: the MCP endpoint; see `#lib/server/mcp/endpoint.ts`. One handler for every method so
// the guard answers each of them the same way: no token is a 401 with the challenge that starts
// the OAuth flow, whatever was asked.
import { createMcpEndpoint } from '#lib/server/mcp/endpoint.ts';
import type { RequestHandler } from './$types';

let endpoint: ReturnType<typeof createMcpEndpoint> | undefined;

const handle: RequestHandler = ({ request }) => (endpoint ??= createMcpEndpoint())(request);

export const GET = handle;
export const POST = handle;
export const DELETE = handle;
