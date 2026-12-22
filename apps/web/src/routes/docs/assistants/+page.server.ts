/**
 * LOR-1252: the guide to connecting Claude or ChatGPT. Public like the other guides; the address
 * and the limits it states are this deployment's.
 */
import { assistantGuide } from '#lib/components/docs/guidesFor.ts';
import { MCP_RATE_LIMITS, mcpResource, resolveAuthOrigin } from '#lib/server/mcp/config.ts';
import { env } from '#lib/server/runtime-env.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent }) => {
	const { locale } = await parent();
	return {
		guide: assistantGuide(locale, {
			address: mcpResource(resolveAuthOrigin(env)),
			calls: MCP_RATE_LIMITS.callsPerWindow,
			proposals: MCP_RATE_LIMITS.proposalsPerWindow
		})
	};
};
