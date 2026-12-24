/**
 * Process-lifetime singletons and env-derived credentials for the table subtree's server
 * routes, same reasoning as `#lib/server/db.ts` and `#lib/server/media.ts`: a route reads
 * these instead of constructing its own gateway wrapper per request.
 */
import { env } from '#lib/server/runtime-env.ts';
import { readGatewayCredentials, type GatewayCredentials } from '@canonry/ai';

export function tableGatewayCredentials(): GatewayCredentials {
	return readGatewayCredentials(env);
}
