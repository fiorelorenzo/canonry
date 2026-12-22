/**
 * LOR-1246: the server half of the consent page (`/auth/consent`). Better Auth runs the
 * authorization (it redirects here with a signed copy of the request, and issues the code
 * once `oauth2Consent` is called); this file is what the page does in between: check that
 * copy, say what is being asked for, and record what the GM chose.
 *
 * **What is trusted.** Only the signed query. The page URL carries the authorize parameters
 * and a signature over them (Better Auth's `sig`, covering every parameter, expiring with
 * the authorization code); `readSignedQuery` keeps just the signed parameters and checks the
 * signature before anything is read from them. The client's identity, the requested scopes
 * and the resource all come from there, never from a form field. The form contributes only
 * the user's choice: which universes, which of the requested scopes, allow or deny.
 *
 * **What the choice means.** The scopes are Better Auth's consent (it stores them, and puts
 * them in the token's `scope`); the universes are ours (`mcp_grant`), and that table, not
 * the token, decides what a request reaches (see `verify.ts`).
 */
import { verifyOAuthQueryParams } from '@better-auth/oauth-provider';
import {
	isMcpScope,
	MCP_SCOPES,
	clearMcpConsent,
	McpGrantError,
	replaceMcpGrants,
	universesGrantableToAssistants,
	type Db,
	type GrantableUniverse,
	type McpScope
} from '@canonry/db';
import { APIError } from 'better-auth/api';
import type { Auth } from '../auth.js';
import { OFFLINE_ACCESS } from './config.js';

export class ConsentRequestError extends Error {
	constructor(
		readonly code:
			| 'invalid_query'
			| 'not_mcp'
			| 'no_scopes'
			| 'no_universe'
			| 'no_scope_chosen'
			| 'scope_not_requested',
		message: string
	) {
		super(message);
		this.name = 'ConsentRequestError';
	}
}

/**
 * The part of a page's query string Better Auth signed, as the string it expects back as
 * `oauth_query`. Mirrors what `oauthProviderClient` does in a browser: the signed
 * parameters are the ones named by `ba_param`, plus `sig` and `ba_param` themselves, so a
 * parameter our own page adds to the URL cannot break the signature.
 */
export function signedQueryOf(search: string): string | null {
	const params = new URLSearchParams(search);
	if (!params.has('sig')) return null;
	const names = new Set(params.getAll('ba_param'));
	if (names.size === 0) return null;
	const signed = new URLSearchParams();
	for (const [key, value] of params) {
		if (key === 'sig' || key === 'ba_param' || names.has(key)) signed.append(key, value);
	}
	return signed.toString();
}

/** The verified authorize parameters, or null when the signature is wrong or expired. */
export async function readSignedQuery(auth: Auth, signed: string): Promise<URLSearchParams | null> {
	const { secret } = await auth.$context;
	if (!(await verifyOAuthQueryParams(signed, secret))) return null;
	return new URLSearchParams(signed);
}

export interface ConsentRequest {
	clientId: string;
	/** The `/mcp` scopes the client asked for, in the order Canonry lists them. */
	scopes: McpScope[];
	/** Whether the client also asked to stay connected (a refresh token). */
	offlineAccess: boolean;
	redirectUri: string;
}

/**
 * What a verified authorize query asks for, refusing the ones this page has nothing to say
 * about: a request that is not for the `/mcp` resource (a token for anything else would not
 * be a token this page can make a promise about), and one that asks for no `/mcp` scope.
 */
export function parseConsentRequest(query: URLSearchParams, resource: string): ConsentRequest {
	const clientId = query.get('client_id');
	const redirectUri = query.get('redirect_uri');
	if (!clientId || !redirectUri) {
		throw new ConsentRequestError(
			'invalid_query',
			'The request is missing its client or redirect.'
		);
	}
	if (!query.getAll('resource').includes(resource)) {
		throw new ConsentRequestError(
			'not_mcp',
			'This request is not for the Canonry MCP resource, so there is nothing here to approve.'
		);
	}
	const asked = new Set((query.get('scope') ?? '').split(/\s+/).filter(Boolean));
	const scopes = MCP_SCOPES.filter((scope) => asked.has(scope));
	if (scopes.length === 0) {
		throw new ConsentRequestError('no_scopes', 'This request asks for no permission to approve.');
	}
	return { clientId, scopes, offlineAccess: asked.has(OFFLINE_ACCESS), redirectUri };
}

export interface ConsentView {
	request: ConsentRequest;
	/** What the client says about itself. A claim, never a proof of who it is. */
	client: {
		name: string | null;
		/** The host of the metadata document URL: the one thing about the client that cannot be
		 * chosen by whoever wrote the document, because the document has to live there. */
		host: string;
		homepage: string | null;
	};
	/** The place the response goes: its host, or the whole URI for a scheme with no host. */
	redirectTarget: string;
	universes: GrantableUniverse[];
}

/** Everything the consent page shows, from a verified query and a signed-in user. */
export async function loadConsentView(args: {
	auth: Auth;
	db: Db;
	headers: Headers;
	userId: string;
	query: URLSearchParams;
	resource: string;
}): Promise<ConsentView> {
	const request = parseConsentRequest(args.query, args.resource);
	// A client that was deleted after the request was signed: the page's own "expired" answer.
	const info = await args.auth.api
		.getOAuthClientPublic({ query: { client_id: request.clientId }, headers: args.headers })
		.catch((err: unknown) => {
			if (err instanceof APIError) {
				throw new ConsentRequestError('invalid_query', 'This client is no longer known.');
			}
			throw err;
		});

	let host = request.clientId;
	try {
		host = new URL(request.clientId).host;
	} catch {
		// A client id that is not a URL is shown as it is.
	}
	const redirect = new URL(request.redirectUri);
	const redirectTarget = redirect.host.length > 0 ? redirect.host : request.redirectUri;

	return {
		request,
		client: {
			name: info.client_name ?? null,
			host,
			// Only an https link is ever offered as a link (CIMD draft-03 §10.6).
			homepage: info.client_uri?.startsWith('https://') ? info.client_uri : null
		},
		redirectTarget,
		universes: await universesGrantableToAssistants(args.db, args.userId)
	};
}

export interface ConsentChoice {
	decision: 'allow' | 'deny';
	universeIds: readonly string[];
	scopes: readonly string[];
}

/**
 * Applies the GM's answer and returns where the browser goes next (the client's redirect
 * with a code, or with `access_denied`).
 *
 * An allow is validated against the signed request, not against the form: the chosen scopes
 * have to be a subset of the requested ones, and at least one universe has to be picked
 * (and be the user's: `replaceMcpGrants` refuses another's). Ownership is checked before
 * anything is written. Better Auth's consent is then recorded and the grants second; if the
 * grant write fails anyway, the consent row is deleted again, because a stored consent is
 * what lets the next authorization skip this page, and one with no grants behind it would
 * send the client into a loop of codes that reach nothing. The other order would leave
 * grants with no consent behind them, listed as a connected assistant that was never connected.
 */
export async function submitConsent(args: {
	auth: Auth;
	db: Db;
	headers: Headers;
	userId: string;
	signedQuery: string;
	resource: string;
	choice: ConsentChoice;
}): Promise<string> {
	const query = await readSignedQuery(args.auth, args.signedQuery);
	if (!query)
		throw new ConsentRequestError('invalid_query', 'The request has expired or was altered.');

	if (args.choice.decision === 'deny') {
		const denied = await args.auth.api.oauth2Consent({
			body: { accept: false, oauth_query: args.signedQuery },
			headers: args.headers
		});
		return denied.url;
	}

	const request = parseConsentRequest(query, args.resource);
	const chosen = [...new Set(args.choice.scopes)];
	if (chosen.length === 0) {
		throw new ConsentRequestError('no_scope_chosen', 'Choose at least one permission.');
	}
	if (!chosen.every((scope) => isMcpScope(scope) && request.scopes.includes(scope))) {
		throw new ConsentRequestError(
			'scope_not_requested',
			'A permission was chosen that was not asked for.'
		);
	}
	if (args.choice.universeIds.length === 0) {
		throw new ConsentRequestError('no_universe', 'Choose at least one universe.');
	}

	const grantable = new Map(
		(await universesGrantableToAssistants(args.db, args.userId)).map((u) => [
			u.id,
			u.assistantsAllowed
		])
	);
	if (!args.choice.universeIds.every((id) => grantable.has(id))) {
		throw new McpGrantError('not_owner', 'a chosen universe is not yours to connect');
	}
	if (!args.choice.universeIds.every((id) => grantable.get(id))) {
		throw new McpGrantError('assistants_off', 'a chosen universe has assistants switched off');
	}

	const accepted = await args.auth.api.oauth2Consent({
		body: {
			accept: true,
			scope: [...chosen, ...(request.offlineAccess ? [OFFLINE_ACCESS] : [])].join(' '),
			oauth_query: args.signedQuery
		},
		headers: args.headers
	});
	try {
		await replaceMcpGrants(args.db, {
			userId: args.userId,
			clientId: request.clientId,
			universeIds: args.choice.universeIds,
			scopes: chosen
		});
	} catch (err) {
		await clearMcpConsent(args.db, { userId: args.userId, clientId: request.clientId });
		throw err;
	}
	return accepted.url;
}
