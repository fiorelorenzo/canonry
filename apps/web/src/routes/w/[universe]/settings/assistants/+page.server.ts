/**
 * The world's connected assistants (LOR-1250): the switch that lets assistants connected over MCP
 * act on this world, off until turned on, and who is connected, with revoke. Owners only, like the
 * consent page that connects them: what an assistant reads goes to its provider on the owner's
 * terms.
 */
import { error, fail } from '@sveltejs/kit';
import { assistantsConnectedToUniverse, eq, revokeMcpGrants } from '@canonry/db';
import { universe } from '@canonry/db/schema';
import { messages } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { MCP_RATE_LIMITS, mcpResource, resolveAuthOrigin } from '#lib/server/mcp/config.ts';
import { env } from '#lib/server/runtime-env.ts';
import { requireMember } from '../access.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals }) => {
	const { universe: world, role } = await requireMember(params, locals);
	if (role !== 'owner') {
		error(403, messages(locals.locale).universe.settings.assistants.ownerOnly);
	}
	const connected = await assistantsConnectedToUniverse(db(), world.id);
	return {
		allowed: world.assistantsAllowed,
		writingStopped: !world.aiEnabled,
		address: mcpResource(resolveAuthOrigin(env)),
		limits: {
			calls: MCP_RATE_LIMITS.callsPerWindow,
			proposals: MCP_RATE_LIMITS.proposalsPerWindow
		},
		assistants: connected.map((assistant) => ({
			clientId: assistant.clientId,
			userId: assistant.userId,
			// What the client calls itself is a claim; the host of its metadata document is the part
			// it could not choose, so both are shown.
			name: assistant.clientName,
			host: URL.canParse(assistant.clientId)
				? new URL(assistant.clientId).host
				: assistant.clientId,
			connectedBy: assistant.userId === locals.user?.id ? null : assistant.userName,
			scopes: assistant.scopes,
			connectedAt: assistant.connectedAt,
			lastCallAt: assistant.lastCallAt
		}))
	};
};

export const actions: Actions = {
	setAllowed: async ({ request, params, locals }) => {
		const { universe: world, role } = await requireMember(params, locals);
		if (role !== 'owner') {
			return fail(403, { error: messages(locals.locale).universe.settings.assistants.ownerOnly });
		}
		const allowed = (await request.formData()).get('allowed') === 'true';
		await db()
			.update(universe)
			.set({ assistantsAllowed: allowed })
			.where(eq(universe.id, world.id));
		return { allowed };
	},

	revoke: async ({ request, params, locals }) => {
		const { universe: world, role } = await requireMember(params, locals);
		const t = messages(locals.locale).universe.settings.assistants;
		if (role !== 'owner') return fail(403, { error: t.ownerOnly });
		const form = await request.formData();
		const userId = form.get('userId');
		const clientId = form.get('clientId');
		if (typeof userId !== 'string' || typeof clientId !== 'string') return fail(400);
		// Scoped to this world, so the two ids from the form can reach no other one's grants. A
		// client left with no world at all loses its consent and refresh tokens too.
		await revokeMcpGrants(db(), { userId, clientId, universeId: world.id });
		return { revoked: true };
	}
};
