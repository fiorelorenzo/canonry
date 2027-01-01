/**
 * LOR-1246: the consent page's loader and action, called the way SvelteKit calls them
 * (`routes/auth/credential-forms.test.ts` does the same for the credential forms), on the
 * real Better Auth instance and the test database. The one substitution is the instance
 * itself: `auth()` is replaced by one built with an in-process Client ID Metadata Document
 * transport, because the client under test has no public HTTPS address.
 *
 * It covers what the page decides and what it must never decide for itself: who is shown as
 * asking, which universes are offered (only the ones the signed-in user owns), that a refused
 * choice writes nothing and keeps the ticks, that an allow records exactly the chosen
 * universes and scopes and sends the browser to the client with a code, and that a request
 * whose signature does not match is not rendered at all.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, liveMcpGrants, type Db } from '@canonry/db';
import { oauthConsent, universe } from '@canonry/db/schema';
import { APIError } from 'better-auth/api';
import { isActionFailure, isRedirect, type Cookies } from '@sveltejs/kit';
import { messages } from '#lib/i18n/index.ts';
import { env } from '#lib/server/runtime-env.ts';
import { resolveAuthOrigin } from '#lib/server/mcp/config.ts';
import { ConsentRequestError, loadConsentView, signedQueryOf } from '#lib/server/mcp/consent.ts';
import { auth } from '#lib/server/auth.ts';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { actions as signInActions } from '../sign-in/+page.server.js';
import { actions as signUpActions } from '../sign-up/+page.server.js';
import { actions, load } from './+page.server.js';

// Whatever the process resolves its origin to: a developer's `.env` may name ORIGIN, and the
// consent route reads the same function.
const ORIGIN = resolveAuthOrigin(env);
const RESOURCE = `${ORIGIN}/mcp`;
const CLIENT_ID = 'https://consent-client.test/client.json';
const REDIRECT = 'http://127.0.0.1:8124/callback';

vi.mock('#lib/server/auth.ts', async (importOriginal) => {
	const original = await importOriginal<typeof import('#lib/server/auth.ts')>();
	const { env: processEnv } = await import('#lib/server/runtime-env.ts');
	const { resolveAuthOrigin: origin } = await import('#lib/server/mcp/config.ts');
	let instance: ReturnType<typeof original.createAuth> | undefined;
	return {
		...original,
		auth: () =>
			(instance ??= original.createAuth({
				baseURL: origin(processEnv),
				origin: origin(processEnv),
				fetchClientMetadataResource: async () =>
					new Response(
						JSON.stringify({
							client_id: 'https://consent-client.test/client.json',
							client_name: 'Consent Test Assistant',
							client_uri: 'https://consent-client.test',
							redirect_uris: ['http://127.0.0.1:8124/callback'],
							grant_types: ['authorization_code', 'refresh_token'],
							response_types: ['code'],
							token_endpoint_auth_method: 'none'
						}),
						{ headers: { 'content-type': 'application/json' } }
					)
			}))
	};
});

type LoadEvent = Parameters<typeof load>[0];
type DecideEvent = Parameters<typeof actions.decide>[0];

describe('/auth/consent (LOR-1246)', () => {
	let db: Db;

	beforeAll(() => {
		db = createDb(env.DATABASE_URL ?? '', { max: 2 });
	});

	afterAll(async () => {
		await closeDb(db);
	});

	/** A signed-up GM with two universes and the cookie of their session. */
	async function gm() {
		const { headers, response } = await auth().api.signUpEmail({
			body: {
				name: 'A Game Master',
				email: `consent-${randomUUID()}@canonry.invalid`,
				password: 'a-long-enough-password'
			},
			returnHeaders: true
		});
		const cookie = headers
			.getSetCookie()
			.map((line) => line.split(';')[0])
			.join('; ');
		const userId = response.user.id;
		const [first] = await db
			.insert(universe)
			.values({
				ownerUserId: userId,
				name: 'Valdoria',
				slug: `v-${randomUUID()}`,
				kind: 'homebrew',
				assistantsAllowed: true
			})
			.returning();
		const [second] = await db
			.insert(universe)
			.values({
				ownerUserId: userId,
				name: 'Ashmark',
				slug: `a-${randomUUID()}`,
				kind: 'homebrew',
				assistantsAllowed: true
			})
			.returning();
		return { userId, cookie, first: first!, second: second! };
	}

	/** What `/oauth2/authorize` does for a signed-in user: redirects to this page. */
	async function consentUrl(cookie: string, overrides: Record<string, string> = {}) {
		const response = await auth().handler(
			new Request(
				`${ORIGIN}/api/auth/oauth2/authorize?${new URLSearchParams({
					response_type: 'code',
					client_id: CLIENT_ID,
					redirect_uri: REDIRECT,
					scope: 'canon:read canon:propose session:submit offline_access',
					state: 's',
					code_challenge: createHash('sha256').update(randomBytes(32)).digest('base64url'),
					code_challenge_method: 'S256',
					resource: RESOURCE,
					prompt: 'consent',
					...overrides
				})}`,
				{ headers: { cookie, accept: 'text/html' } }
			)
		);
		return new URL(response.headers.get('location') ?? '', ORIGIN);
	}

	function loadEvent(who: { userId: string; cookie: string } | null, url: URL, locale = 'en') {
		return {
			locals: { user: who ? { id: who.userId } : null, locale },
			url,
			request: new Request(url, { headers: who ? { cookie: who.cookie } : {} })
		} as unknown as LoadEvent;
	}

	function decideEvent(
		who: { userId: string; cookie: string },
		fields: Record<string, string | string[]>,
		locale = 'en'
	) {
		const formData = new FormData();
		for (const [key, value] of Object.entries(fields))
			for (const one of Array.isArray(value) ? value : [value]) formData.append(key, one);
		return {
			locals: { user: { id: who.userId }, locale },
			request: new Request(`${ORIGIN}/auth/consent?/decide`, {
				method: 'POST',
				body: formData,
				headers: { cookie: who.cookie }
			})
		} as unknown as DecideEvent;
	}

	it('sends a signed-out visitor to sign-in with the request attached', async () => {
		const who = await gm();
		const url = await consentUrl(who.cookie);
		const outcome: unknown = await Promise.resolve(load(loadEvent(null, url))).catch(
			(e: unknown) => e
		);
		expect(isRedirect(outcome)).toBe(true);
		if (!isRedirect(outcome)) return;
		expect(outcome.location).toBe(`/auth/sign-in?${signedQueryOf(url.search)}`);
	});

	it('shows who asks, what for, and only the universes this user owns', async () => {
		const who = await gm();
		const stranger = await gm();
		const url = await consentUrl(who.cookie);

		const data = (await load(loadEvent(who, url))) as {
			problem: string | null;
			oauthQuery: string | null;
			view: {
				client: { name: string; host: string; homepage: string | null };
				request: { scopes: string[]; offlineAccess: boolean };
				redirectTarget: string;
				universes: { id: string; name: string }[];
			} | null;
		};
		expect(data.problem).toBeNull();
		expect(data.oauthQuery).toBe(signedQueryOf(url.search));
		expect(data.view?.client).toEqual({
			name: 'Consent Test Assistant',
			host: 'consent-client.test',
			homepage: 'https://consent-client.test'
		});
		expect(data.view?.request.scopes).toEqual(['canon:read', 'canon:propose', 'session:submit']);
		expect(data.view?.redirectTarget).toBe('127.0.0.1:8124');
		const offered = data.view?.universes.map((u) => u.id) ?? [];
		expect(offered.sort()).toEqual([who.first.id, who.second.id].sort());
		expect(offered).not.toContain(stranger.first.id);
	});

	it('renders nothing for a request whose signature does not match', async () => {
		const who = await gm();
		const url = await consentUrl(who.cookie);
		url.searchParams.set('redirect_uri', 'https://attacker.test/callback');

		const data = (await load(loadEvent(who, url))) as { problem: string; view: unknown };
		expect(data.problem).toBe('expired');
		expect(data.view).toBeNull();
	});

	it('turns a client the provider no longer knows into the handled error, not a 500', async () => {
		const who = await gm();
		const query = new URLSearchParams({
			client_id: CLIENT_ID,
			redirect_uri: REDIRECT,
			scope: 'canon:read',
			resource: RESOURCE
		});
		const gone = {
			api: {
				getOAuthClientPublic: async () => {
					throw new APIError('NOT_FOUND', { message: 'client not found' });
				}
			}
		} as unknown as ReturnType<typeof auth>;
		await expect(
			loadConsentView({
				auth: gone,
				db,
				headers: new Headers(),
				userId: who.userId,
				query,
				resource: RESOURCE
			})
		).rejects.toBeInstanceOf(ConsentRequestError);
	});

	it('does not treat a missing decision as an allow', async () => {
		const who = await gm();
		const signed = signedQueryOf((await consentUrl(who.cookie)).search)!;
		const outcome: unknown = await Promise.resolve(
			actions.decide(
				decideEvent(who, { oauth_query: signed, universe: [who.first.id], scope: ['canon:read'] })
			)
		).catch((e: unknown) => e);
		expect(isRedirect(outcome)).toBe(true);
		if (!isRedirect(outcome)) return;
		expect(new URL(outcome.location).searchParams.get('error')).toBe('access_denied');
		expect(await liveMcpGrants(db, { userId: who.userId, clientId: CLIENT_ID })).toEqual([]);
	});

	it('records exactly the universes and scopes ticked, and sends the browser to the client with a code', async () => {
		const who = await gm();
		const url = await consentUrl(who.cookie);
		const signed = signedQueryOf(url.search)!;

		const outcome: unknown = await Promise.resolve(
			actions.decide(
				decideEvent(who, {
					oauth_query: signed,
					decision: 'allow',
					universe: [who.first.id],
					scope: ['canon:read', 'canon:propose']
				})
			)
		).catch((e: unknown) => e);

		expect(isRedirect(outcome)).toBe(true);
		if (!isRedirect(outcome)) return;
		expect(outcome.status).toBe(303);
		const next = new URL(outcome.location);
		expect(next.origin + next.pathname).toBe(REDIRECT);
		expect(next.searchParams.get('code')).toBeTruthy();
		expect(next.searchParams.get('state')).toBe('s');

		const grants = await liveMcpGrants(db, { userId: who.userId, clientId: CLIENT_ID });
		expect(grants.map((g) => [g.universeId, g.scopes])).toEqual([
			[who.first.id, ['canon:read', 'canon:propose']]
		]);
	});

	it('sends access_denied and records nothing when the GM denies', async () => {
		const who = await gm();
		const signed = signedQueryOf((await consentUrl(who.cookie)).search)!;

		const outcome: unknown = await Promise.resolve(
			actions.decide(
				decideEvent(who, { oauth_query: signed, decision: 'deny', universe: [who.first.id] })
			)
		).catch((e: unknown) => e);

		expect(isRedirect(outcome)).toBe(true);
		if (!isRedirect(outcome)) return;
		expect(new URL(outcome.location).searchParams.get('error')).toBe('access_denied');
		expect(await liveMcpGrants(db, { userId: who.userId, clientId: CLIENT_ID })).toEqual([]);
	});

	it('refuses an allow with nothing ticked, keeps the ticks and says so in the interface language', async () => {
		const who = await gm();
		const signed = signedQueryOf((await consentUrl(who.cookie)).search)!;

		const noUniverse = await actions.decide(
			decideEvent(who, { oauth_query: signed, decision: 'allow', scope: ['canon:read'] })
		);
		expect(isActionFailure(noUniverse)).toBe(true);
		if (!isActionFailure(noUniverse)) return;
		expect(noUniverse.status).toBe(400);
		expect(noUniverse.data).toMatchObject({
			error: 'Tick at least one world.',
			scope: ['canon:read']
		});

		const italian = await actions.decide(
			decideEvent(who, { oauth_query: signed, decision: 'allow', universe: [who.first.id] }, 'it')
		);
		expect(isActionFailure(italian) && italian.data).toMatchObject({
			error: 'Seleziona almeno una cosa che può fare.',
			universe: [who.first.id]
		});
		expect(await liveMcpGrants(db, { userId: who.userId, clientId: CLIENT_ID })).toEqual([]);
	});

	it('shows the request again at the address a refused choice was posted to', async () => {
		const who = await gm();
		const url = await consentUrl(who.cookie);
		const first = (await load(loadEvent(who, url))) as { oauthQuery: string };
		const posted = new URL(`?/decide&${first.oauthQuery}`, url);
		const refused = await actions.decide(
			decideEvent(who, { oauth_query: first.oauthQuery, scope: 'canon:read', decision: 'allow' })
		);
		expect(isActionFailure(refused)).toBe(true);
		const again = (await load(loadEvent(who, posted))) as { view: unknown; problem: unknown };
		expect(again.problem).toBeNull();
		expect(again.view).not.toBeNull();
	});

	it('offers a world with assistants switched off as such, and grants nothing for it', async () => {
		const who = await gm();
		await db
			.update(universe)
			.set({ assistantsAllowed: false })
			.where(eq(universe.id, who.first.id));
		const url = await consentUrl(who.cookie);

		const data = (await load(loadEvent(who, url))) as {
			view: { universes: { id: string; assistantsAllowed: boolean }[] };
		};
		expect(Object.fromEntries(data.view.universes.map((u) => [u.id, u.assistantsAllowed]))).toEqual(
			{ [who.first.id]: false, [who.second.id]: true }
		);

		const refused = await actions.decide(
			decideEvent(who, {
				oauth_query: signedQueryOf(url.search)!,
				decision: 'allow',
				universe: [who.first.id, who.second.id],
				scope: ['canon:read']
			})
		);
		expect(isActionFailure(refused) && refused.data).toMatchObject({
			error: messages('en').auth.consent.errors.assistantsOff
		});
		expect(await liveMcpGrants(db, { userId: who.userId, clientId: CLIENT_ID })).toEqual([]);
		expect(await db.select().from(oauthConsent).where(eq(oauthConsent.userId, who.userId))).toEqual(
			[]
		);
	});

	it('refuses a universe that belongs to somebody else', async () => {
		const who = await gm();
		const stranger = await gm();
		const signed = signedQueryOf((await consentUrl(who.cookie)).search)!;

		const outcome = await actions.decide(
			decideEvent(who, {
				oauth_query: signed,
				decision: 'allow',
				universe: [stranger.first.id],
				scope: ['canon:read']
			})
		);
		expect(isActionFailure(outcome) && outcome.data).toMatchObject({
			error: 'You can only connect an assistant to a world you own.'
		});
		expect(await liveMcpGrants(db, { userId: stranger.userId, clientId: CLIENT_ID })).toEqual([]);
	});

	it('refuses a form that was not built from this request', async () => {
		const who = await gm();
		const url = await consentUrl(who.cookie);
		const tampered = new URLSearchParams(signedQueryOf(url.search)!);
		tampered.set('scope', 'canon:read canon:propose session:submit');
		tampered.set('client_id', 'https://other.test/client.json');

		const outcome = await actions.decide(
			decideEvent(who, {
				oauth_query: tampered.toString(),
				decision: 'allow',
				universe: [who.first.id],
				scope: ['canon:read']
			})
		);
		expect(isActionFailure(outcome)).toBe(true);
	});
});

describe('signing in or up in the middle of an authorization carries on to consent (LOR-1246)', () => {
	type SignInEvent = Parameters<typeof signInActions.signIn>[0] &
		Parameters<typeof signUpActions.signUp>[0];

	/** The sign-in page's URL for a signed-out visitor: Better Auth's redirect from authorize. */
	async function signInUrl() {
		const response = await auth().handler(
			new Request(
				`${ORIGIN}/api/auth/oauth2/authorize?${new URLSearchParams({
					response_type: 'code',
					client_id: CLIENT_ID,
					redirect_uri: REDIRECT,
					scope: 'canon:read',
					code_challenge: createHash('sha256').update(randomBytes(32)).digest('base64url'),
					code_challenge_method: 'S256',
					resource: RESOURCE
				})}`,
				{ headers: { accept: 'text/html' } }
			)
		);
		const location = new URL(response.headers.get('location') ?? '', ORIGIN);
		expect(location.pathname).toBe('/auth/sign-in');
		return location;
	}

	function post(fields: Record<string, string>) {
		const formData = new FormData();
		for (const [key, value] of Object.entries(fields)) formData.set(key, value);
		const written = new Map<string, string>();
		return {
			written,
			event: {
				request: new Request(`${ORIGIN}/auth/sign-in?/signIn`, { method: 'POST', body: formData }),
				cookies: {
					set: (name: string, value: string) => written.set(name, value)
				} as unknown as Cookies,
				locals: { locale: 'en' },
				getClientAddress: () => '192.0.2.1'
			} as SignInEvent
		};
	}

	it('sign-in resumes the request and lands on the consent page', async () => {
		const email = `resume-${randomUUID()}@canonry.invalid`;
		await auth().api.signUpEmail({
			body: { name: 'G', email, password: 'a-long-enough-password' }
		});
		const signed = signedQueryOf((await signInUrl()).search)!;

		const { event, written } = post({
			email,
			password: 'a-long-enough-password',
			oauth_query: signed
		});
		const outcome: unknown = await Promise.resolve(signInActions.signIn(event)).catch(
			(e: unknown) => e
		);
		expect(isRedirect(outcome)).toBe(true);
		if (!isRedirect(outcome)) return;
		expect(new URL(outcome.location, ORIGIN).pathname).toBe('/auth/consent');
		expect(written.size).toBeGreaterThan(0);
	});

	it('sign-up does the same for a new account', async () => {
		const signed = signedQueryOf((await signInUrl()).search)!;
		const { event } = post({
			name: 'New GM',
			email: `new-${randomUUID()}@canonry.invalid`,
			password: 'a-long-enough-password',
			oauth_query: signed
		});
		const outcome: unknown = await Promise.resolve(signUpActions.signUp(event)).catch(
			(e: unknown) => e
		);
		expect(isRedirect(outcome)).toBe(true);
		if (!isRedirect(outcome)) return;
		expect(new URL(outcome.location, ORIGIN).pathname).toBe('/auth/consent');
	});

	it('a sign-in with no request attached still goes home', async () => {
		const email = `plain-${randomUUID()}@canonry.invalid`;
		await auth().api.signUpEmail({
			body: { name: 'G', email, password: 'a-long-enough-password' }
		});
		const { event } = post({ email, password: 'a-long-enough-password' });
		const outcome: unknown = await Promise.resolve(signInActions.signIn(event)).catch(
			(e: unknown) => e
		);
		expect(isRedirect(outcome) && outcome.location).toBe('/');
	});

	it('does not attach the request to a tampered form', async () => {
		const email = `tamper-${randomUUID()}@canonry.invalid`;
		await auth().api.signUpEmail({
			body: { name: 'G', email, password: 'a-long-enough-password' }
		});
		const tampered = new URLSearchParams(signedQueryOf((await signInUrl()).search)!);
		tampered.set('redirect_uri', 'https://attacker.test/callback');

		const { event } = post({
			email,
			password: 'a-long-enough-password',
			oauth_query: tampered.toString()
		});
		const outcome = await Promise.resolve(signInActions.signIn(event)).catch((e: unknown) => e);
		// Better Auth refuses the altered query itself (`invalid_signature`), so the sign-in
		// fails rather than carrying the attacker's redirect anywhere.
		expect(isActionFailure(outcome) || (isRedirect(outcome) && outcome.location === '/')).toBe(
			true
		);
	});
});
