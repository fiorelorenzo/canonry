/**
 * `/auth/consent` (LOR-1246): where an MCP client's authorization request lands once the GM
 * is signed in. Better Auth sends the browser here with a signed copy of the request in the
 * URL (`consentPage` in `#lib/server/auth.ts`); this page says who is asking, lets the GM
 * pick which universes the client reaches and with which scopes, and sends the browser on
 * to the client. All of the decision logic is `#lib/server/mcp/consent.ts`; this file is the
 * SvelteKit shell around it.
 *
 * `decide` is a plain form action with no `use:enhance` on purpose. Its answer is a redirect
 * to the *client's* address (a loopback port, an `https://` callback, sometimes a custom
 * scheme), and a full browser navigation is the one thing every such address works with.
 * It also means the page works without JavaScript, like the credential forms next to it.
 */
import { fail, redirect } from '@sveltejs/kit';
import { McpGrantError } from '@canonry/db';
import { auth } from '#lib/server/auth.ts';
import { db } from '#lib/server/db.ts';
import { oauthQueryOf, formString } from '#lib/server/auth-forms.ts';
import { env } from '#lib/server/runtime-env.ts';
import { messages } from '#lib/i18n/index.ts';
import {
	ConsentRequestError,
	loadConsentView,
	readSignedQuery,
	submitConsent,
	type ConsentView
} from '#lib/server/mcp/consent.ts';
import { mcpResource, resolveAuthOrigin } from '#lib/server/mcp/config.ts';
import type { Actions, PageServerLoad } from './$types';

const resource = () => mcpResource(resolveAuthOrigin(env));

export type ConsentProblem = 'expired' | 'notMcp' | 'noScopes';

export const load: PageServerLoad = async ({ locals, url, request, setHeaders }) => {
	// This page approves access with one click, so it must not be drawable inside somebody else's
	// page: a framed copy under an invisible overlay is how a click gets stolen. Both headers,
	// because `frame-ancestors` is the standard and `x-frame-options` is what older browsers read.
	setHeaders({ 'content-security-policy': "frame-ancestors 'none'", 'x-frame-options': 'DENY' });
	const oauthQuery = oauthQueryOf(url);
	// A signed-out visitor only gets here from a stale link: Better Auth sends them to sign-in
	// first. Sign-in with the same signed request resumes the authorization where it stopped.
	if (!locals.user) redirect(303, oauthQuery ? `/auth/sign-in?${oauthQuery}` : '/auth/sign-in');

	const verified = oauthQuery ? await readSignedQuery(auth(), oauthQuery) : null;
	if (!oauthQuery || !verified) {
		return {
			oauthQuery: null,
			view: null as ConsentView | null,
			problem: 'expired' as ConsentProblem
		};
	}
	try {
		const view = await loadConsentView({
			auth: auth(),
			db: db(),
			headers: request.headers,
			userId: locals.user.id,
			query: verified,
			resource: resource()
		});
		return { oauthQuery, view, problem: null as ConsentProblem | null };
	} catch (err) {
		if (err instanceof ConsentRequestError) {
			const problem: ConsentProblem =
				err.code === 'not_mcp' ? 'notMcp' : err.code === 'no_scopes' ? 'noScopes' : 'expired';
			return { oauthQuery: null, view: null as ConsentView | null, problem };
		}
		throw err;
	}
};

export const actions: Actions = {
	decide: async ({ request, locals }) => {
		if (!locals.user) redirect(303, '/auth/sign-in');
		const t = messages(locals.locale).auth.consent;
		const formData = await request.formData();
		const universes = formData.getAll('universe').filter((v) => typeof v === 'string');
		const scopes = formData.getAll('scope').filter((v) => typeof v === 'string');
		const decision = formString(formData, 'decision') === 'allow' ? 'allow' : 'deny';

		let next: string;
		try {
			next = await submitConsent({
				auth: auth(),
				db: db(),
				headers: request.headers,
				userId: locals.user.id,
				signedQuery: formString(formData, 'oauth_query'),
				resource: resource(),
				choice: { decision, universeIds: universes, scopes }
			});
		} catch (err) {
			// What goes back is the tick state, so a refused choice does not clear the form.
			const kept = { universe: universes, scope: scopes };
			if (err instanceof ConsentRequestError) {
				const message =
					err.code === 'no_universe'
						? t.errors.noUniverse
						: err.code === 'no_scope_chosen'
							? t.errors.noScope
							: err.code === 'scope_not_requested'
								? t.errors.scopeNotAsked
								: t.problems.expired;
				const field =
					err.code === 'no_universe' ? 'universe' : err.code === 'no_scope_chosen' ? 'scope' : null;
				return fail(400, { error: message, field, ...kept });
			}
			if (err instanceof McpGrantError) {
				return fail(400, {
					error:
						err.code === 'not_owner'
							? t.errors.notYours
							: err.code === 'assistants_off'
								? t.errors.assistantsOff
								: t.errors.scopeNotAsked,
					field: null,
					...kept
				});
			}
			throw err;
		}
		// The client's own address, registered with Better Auth and checked against its document, so
		// external on purpose. SvelteKit still refuses `javascript:` and `data:` here.
		redirect(303, next, { external: true });
	}
};
