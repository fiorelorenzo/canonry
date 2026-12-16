// LOR-1246: Better Auth answers this document; see `#lib/server/mcp/discovery.ts`.
import { serveDiscovery } from '#lib/server/mcp/discovery.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ request }) => serveDiscovery(request);
export const OPTIONS: RequestHandler = ({ request }) => serveDiscovery(request);
