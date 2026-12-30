/**
 * Better Auth 1.6.29 (issue #86). One instance for the process, built on first use rather
 * than at import (issue #307): `auth()` is the accessor, shaped exactly like
 * `#lib/server/db.ts`'s `db()`, and evaluating this module constructs nothing.
 *
 * It used to be an eager `export const auth = betterAuth(...)`, which meant `db()` ran at
 * import. SvelteKit's postbuild `analyse` step imports every built server chunk in a fresh
 * process to work out each route's options, so `vite build` needed a usable DATABASE_URL to
 * compile an app that never queried anything, and `apps/web/vite.config.ts` had to invent
 * one pointing at the shared dev database (#297). Nothing read it, which was luck rather
 * than design: the day a `betterAuth` option, plugin or adapter reads the database while
 * constructing, a build becomes a write against a database nobody chose.
 *
 * What #86 actually wanted from eagerness was failing loudly at boot rather than
 * half-working, and that survives without constructing anything: `assertAuthEnvironment`
 * runs at import, under the same `building` guard as before, and checks the two things that
 * can only be wrong through misconfiguration - a missing signing secret, and a social
 * provider with a client id but no secret. Both are pure environment reads. A real process
 * with a broken auth configuration still dies before it accepts a request; a build reads
 * neither.
 *
 * The adapter and the SvelteKit mount both come from the installed package rather than
 * general Better Auth folklore: `drizzleAdapter` lives at `better-auth/adapters/drizzle`
 * (re-exported from the separate `@better-auth/drizzle-adapter` package), and the SvelteKit
 * integration needs no catch-all route file at all - `svelteKitHandler` (mounted in
 * hooks.server.ts) matches `/api/auth/*` against the raw request URL and calls
 * `auth().handler` directly, so there is nothing under `src/routes/api/auth` to create.
 * Verified by reading `node_modules/better-auth/dist/adapters/drizzle-adapter` and
 * `node_modules/better-auth/dist/integrations/svelte-kit.d.mts` in this checkout, not
 * assumed from a blog post.
 */
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { APIError } from 'better-auth/api';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import type { ClientMetadataResourceFetch } from '@better-auth/oauth-provider';
import { building, dev } from '$app/env';
import { env } from '#lib/server/runtime-env.ts';
import { and, ensureBilling, eq, othersBuildOnWorldsOf, revokeAllMcpGrants } from '@canonry/db';
import {
	account,
	jwks,
	oauthAccessToken,
	oauthClient,
	oauthClientAssertion,
	oauthClientResource,
	oauthConsent,
	oauthRefreshToken,
	oauthResource,
	session,
	user,
	verification
} from '@canonry/db/schema';
import { db } from './db';
import { buildCimdTransport } from './mcp/cimd-transport.js';
import { buildOauthPlugins, DEV_BASE_URL, resolveAuthOrigin } from './mcp/config.js';
import { buildMailTransport } from './mail/transport.js';
import { makeSendResetPassword } from './mail/reset-password.js';
import { makeSendDeleteAccountVerification } from './mail/delete-account.js';
import { endSubscriptionBeforeDeletion, paymentsConfigured } from './billing/subscription.js';
import { finishWithdrawalsOf, withdrawalDeps } from './billing/withdrawals.js';
import { deleteWorldsOf } from './world-deletion.js';

interface SocialProviderEnvVars {
	idVar: string;
	secretVar: string;
}

// Every provider this deployment knows how to wire up. Adding a third provider is one
// entry here, nothing else - the loop below and the fail-loud check are provider-agnostic.
const SOCIAL_PROVIDER_ENV: Record<string, SocialProviderEnvVars> = {
	github: { idVar: 'GITHUB_CLIENT_ID', secretVar: 'GITHUB_CLIENT_SECRET' },
	google: { idVar: 'GOOGLE_CLIENT_ID', secretVar: 'GOOGLE_CLIENT_SECRET' }
};

export class MissingSocialProviderSecretError extends Error {
	constructor(provider: string, idVar: string, secretVar: string) {
		super(
			`${idVar} is set but ${secretVar} is not: social sign-in with "${provider}" would ` +
				`start and then fail on every callback. Set both or neither - a half-configured ` +
				`provider never ships silently disabled.`
		);
		this.name = 'MissingSocialProviderSecretError';
	}
}

/**
 * Reads every social provider configured from the environment, throwing loudly the
 * moment one has a client id but no matching secret rather than quietly dropping it
 * from the sign-in screen (issue #86: "failing loudly at startup ... rather than
 * half-working"). A provider whose id var is unset is simply not offered - that is a
 * deployment choice, not a misconfiguration.
 */
export function buildSocialProviders(
	vars: NodeJS.ProcessEnv
): Record<string, { clientId: string; clientSecret: string }> {
	const providers: Record<string, { clientId: string; clientSecret: string }> = {};
	for (const [provider, { idVar, secretVar }] of Object.entries(SOCIAL_PROVIDER_ENV)) {
		const clientId = vars[idVar];
		if (!clientId) continue;
		const clientSecret = vars[secretVar];
		if (!clientSecret) throw new MissingSocialProviderSecretError(provider, idVar, secretVar);
		providers[provider] = { clientId, clientSecret };
	}
	return providers;
}

/**
 * Everything about the auth configuration that can only be wrong through misconfiguration,
 * checked without building anything. Called at import below, so a real process still dies
 * at boot rather than on the first sign-in attempt (issue #86: "failing loudly at startup
 * ... rather than half-working").
 *
 * `buildSocialProviders`'s result is discarded here on purpose: it is a pure read of the
 * environment whose only side effect is the throw, and `buildAuth` calls it again for real
 * when it actually needs the map.
 */
export function assertAuthEnvironment(vars: NodeJS.ProcessEnv): void {
	if (!vars.BETTER_AUTH_SECRET) {
		throw new Error(
			"BETTER_AUTH_SECRET is not set: sessions cannot be signed without it, and Better Auth's " +
				'own insecure built-in default is not an acceptable fallback for a real deployment.'
		);
	}
	buildSocialProviders(vars);
}

// Everywhere except during a build. SvelteKit's postbuild analysis imports every server
// module to work out which routes are prerenderable, with no environment behind it, so a
// module-level throw here fails `vite build` and therefore CI, which has no secrets and
// should not need any to compile the app. `building` is the framework's own answer to
// exactly this: refuse at process boot, stay quiet while the bundler is reading.
if (!building) assertAuthEnvironment(env);

/** Where Better Auth sends a signed-out user, and a signed-in one who has to approve a
 * client, in the middle of an OAuth authorization (LOR-1246). Both are pages of this app. */
export const OAUTH_LOGIN_PAGE = '/auth/sign-in';
export const OAUTH_CONSENT_PAGE = '/auth/consent';

export interface CreateAuthSettings {
	/** Better Auth's `baseURL`: `BETTER_AUTH_URL`, else `ORIGIN`, else the dev server's loopback
	 * hosts (`DEV_BASE_URL`). The OAuth provider needs one at startup (it is the issuer), so it
	 * can no longer be left unset and inferred from the first request. */
	baseURL: NonNullable<BetterAuthOptions['baseURL']>;
	/** The public origin the OAuth provider binds tokens to and advertises (`resolveAuthOrigin`). */
	origin: string;
	/** The one transport Client ID Metadata Documents are fetched through. */
	fetchClientMetadataResource: ClientMetadataResourceFetch;
}

/**
 * Builds a Better Auth instance for these settings. `auth()` below is the process's one
 * instance, built from the environment; the OAuth tests build their own with an in-process
 * metadata transport, because a client under test has no public HTTPS address. Exported for
 * that and nothing else: application code reads `auth()`.
 *
 * The options are written inline, not as a `BetterAuthOptions` constant, so the instance
 * keeps the type of the plugins it carries (`auth.api.oauth2Consent`, `$Infer`) and `Auth`
 * below is the real thing, not a widened contract.
 */
export function createAuth(settings: CreateAuthSettings) {
	return betterAuth({
		baseURL: settings.baseURL,
		// No build-time placeholder any more: a build never reaches this function, and the
		// import-time guard above has already established that a real process without a real
		// secret dies before it serves a request.
		secret: env.BETTER_AUTH_SECRET,
		database: drizzleAdapter(db(), {
			provider: 'pg',
			// Better Auth's own table/column names, already the exact shape packages/db/src/
			// schema/auth.ts carries (see that file's own doc comment) - usePlural defaults to
			// false, which matches the singular `user`/`session`/`account`/`verification` names.
			// LOR-1246: the OAuth provider's tables, from packages/db/src/schema/oauth.ts, which
			// the guard in ./mcp/oauth-schema.test.ts holds to what the installed plugins declare.
			schema: {
				user,
				session,
				account,
				verification,
				jwks,
				oauthClient,
				oauthResource,
				oauthClientResource,
				oauthRefreshToken,
				oauthAccessToken,
				oauthConsent,
				oauthClientAssertion
			}
		}),
		// LOR-1246: the JWT plugin's own `/token` route would give a browser session a JWT
		// signed with the key access tokens use. Clients get tokens from `/oauth2/token`.
		disabledPaths: ['/token'],
		plugins: buildOauthPlugins({
			origin: settings.origin,
			loginPage: OAUTH_LOGIN_PAGE,
			consentPage: OAUTH_CONSENT_PAGE,
			fetchClientMetadataResource: settings.fetchClientMetadataResource
		}),
		// `/api/auth/*` only, which no page of ours calls for these two: the forms have
		// `attempt-limits.ts`. The library's window ends an hour after the last try, not the first.
		rateLimit: {
			customRules: {
				'/sign-up/email': { window: 3600, max: 10 },
				'/request-password-reset': { window: 3600, max: 10 }
			}
		},
		emailAndPassword: {
			enabled: true,
			// #151: the forgotten-password link the sign-in form already carries. The actual
			// loud-vs-silent-failure handling lives in ./mail/reset-password.ts's own doc
			// comment, not here - this line only wires the transport in.
			sendResetPassword: makeSendResetPassword({ db: db(), transport: buildMailTransport(env) }),
			// LOR-1969: the link went to the address and came back, which is the one proof of an
			// address this app has, and staff are recognised by a proven one (`admin.ts`). The
			// sessions of whoever held the old password end with it, or they would be proven too.
			revokeSessionsOnPasswordReset: true,
			onPasswordReset: async ({ user: account }) => {
				await db().transaction(async (tx) => {
					const [first] = await tx
						.update(user)
						.set({ emailVerified: true })
						.where(and(eq(user.id, account.id), eq(user.emailVerified, false)))
						.returning({ id: user.id });
					// The first proof: what was connected before it may not be the owner's.
					if (first) await revokeAllMcpGrants(tx, account.id);
				});
			}
		},
		// #154: turns on Better Auth's /delete-user with the emailed-confirmation path -
		// off by default, because a signed-in session could otherwise destroy an account,
		// and every universe under it (`universe.owner_user_id` is `ON DELETE CASCADE`),
		// with one click and no way back. The loud-vs-silent-failure handling lives in
		// ./mail/delete-account.ts's own doc comment, same reasoning as sendResetPassword
		// above. `settings/account/+page.server.ts`'s requestDeletion action also passes
		// the account's current password on this same call, which Better Auth verifies
		// before it ever sends the mail (issue #154's own decision: a hijacked session
		// with neither the password nor the inbox gets neither step).
		user: {
			deleteUser: {
				enabled: true,
				// LOR-1974: the subscription is cancelled before the account goes. When Stripe
				// does not confirm it the account stays, so nothing is left billing; the link that
				// brought the reader here is spent, and the page says to ask for a new one.
				beforeDelete: async (account) => {
					// LOR-2215: asked before the subscription ends or a world goes, so a refusal
					// leaves the account whole.
					if (await othersBuildOnWorldsOf(db(), account.id)) {
						throw new APIError('FOUND', undefined, {
							location: '/settings/delete?worlds=in-use'
						});
					}
					try {
						if (paymentsConfigured(env)) await finishWithdrawalsOf(withdrawalDeps(), account.id);
						await endSubscriptionBeforeDeletion(account.id);
					} catch (err) {
						console.error('billing: the subscription could not be cancelled:', err);
						throw new APIError('FOUND', undefined, {
							location: '/settings/delete?billing=failed'
						});
					}
					await deleteWorldsOf(db(), account.id);
				},
				sendDeleteAccountVerification: makeSendDeleteAccountVerification({
					db: db(),
					transport: buildMailTransport(env)
				})
			}
		},
		socialProviders: buildSocialProviders(env),
		databaseHooks: {
			user: {
				create: {
					// SPEC.md §15: a stated, finite ceiling from the account's first moment, not
					// a page that quietly assumes one exists later. Runs after the user row's own
					// transaction commits (Better Auth's own hook contract), so it cannot see or
					// join that transaction - a second, separate write is the correct shape here,
					// not a workaround.
					after: async (createdUser) => {
						await ensureBilling(db(), createdUser.id);
					}
				}
			}
		}
	});
}

/**
 * This deployment's Better Auth instance type, inferred from the factory so it carries the
 * OAuth provider's endpoints along with sessions. It was a bare `BetterAuthInstance<
 * BetterAuthOptions>` while this app passed no plugins, because then there was nothing to
 * infer; `$Infer.Session.user` still resolves to the concrete `{ id, createdAt, updatedAt,
 * email, emailVerified, name, image }` that `app.d.ts` puts on `event.locals`.
 */
export type Auth = ReturnType<typeof createAuth>;

function buildAuth(): Auth {
	return createAuth({
		baseURL: env.BETTER_AUTH_URL ?? env.ORIGIN ?? DEV_BASE_URL,
		origin: resolveAuthOrigin(env),
		fetchClientMetadataResource: buildCimdTransport({ devRoutes: env.CIMD_DEV_ROUTES, dev })
	});
}

let instance: Auth | undefined;

/**
 * The process's one Better Auth instance, built the first time something asks for it. Every
 * caller goes through this rather than holding its own: the drizzle adapter it wraps shares
 * `db()`'s single handle, so connection count stays a property of the process.
 */
export function auth(): Auth {
	instance ??= buildAuth();
	return instance;
}
