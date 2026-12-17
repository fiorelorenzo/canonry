// LOR-1246: Better Auth as the OAuth provider for MCP clients. Every table here except
// `mcp_grant` is the storage of one of Better Auth's own plugins (`jwt`, and
// `@better-auth/mcp` on top of `@better-auth/oauth-provider`), so the shapes are not a
// design choice: they are what `getAuthTables` declares for the installed version, carried
// by hand for the reason `./auth.ts` states, and guarded the same way. The guard lives in
// `apps/web/src/lib/server/mcp/oauth-schema.test.ts` rather than next to
// `../../test/auth-schema.test.ts`, because the plugin list that decides which tables
// exist is `apps/web`'s and this package cannot reach it.
//
// The drizzle adapter resolves a field by the property key on these objects, not by the
// column name, so a key here is exactly Better Auth's camelCase field name and the column
// is the snake_case the rest of the schema uses. Better Auth generates every id itself,
// hence text.
//
// `references` on a client are against `oauth_client.client_id`, not its `id`: for a Client
// ID Metadata Document client the `client_id` is the document's URL, and that is what every
// token, consent and resource link carries.
import { sql } from 'drizzle-orm';
import {
	boolean,
	check,
	index,
	integer,
	jsonb,
	pgTable,
	text,
	timestamp,
	unique,
	uniqueIndex,
	uuid
} from 'drizzle-orm/pg-core';
import { session, user } from './auth.js';
import { mcpCallOutcomeEnum } from './enums.js';
import { universe } from './universe.js';

const tz = (name: string) => timestamp(name, { withTimezone: true });

// The JWT plugin's signing keys. Access tokens for `/mcp` are JWTs signed with the newest
// one, and a resource server verifies them against this set. The private half is stored
// encrypted with the Better Auth secret (the plugin's default, left on).
export const jwks = pgTable('jwks', {
	id: text('id').primaryKey(),
	publicKey: text('public_key').notNull(),
	privateKey: text('private_key').notNull(),
	createdAt: tz('created_at').notNull(),
	expiresAt: tz('expires_at'),
	alg: text('alg'),
	crv: text('crv')
});

// Every OAuth client this server has heard of. For MCP they are all Client ID Metadata
// Document clients (`client_discovery_id = 'cimd'`): a row is written the first time a
// client's metadata URL is used and refreshed from that URL afterwards, never created by
// hand. `user_id` stays null for those, and is `set null` rather than cascading because a
// client is not owned by the account that happened to be the first to use it.
export const oauthClient = pgTable('oauth_client', {
	id: text('id').primaryKey(),
	clientId: text('client_id').notNull().unique(),
	clientSecret: text('client_secret'),
	clientDiscoveryId: text('client_discovery_id'),
	disabled: boolean('disabled').default(false),
	skipConsent: boolean('skip_consent'),
	enableEndSession: boolean('enable_end_session'),
	subjectType: text('subject_type'),
	scopes: text('scopes').array(),
	clientCredentialsScopes: text('client_credentials_scopes').array(),
	userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
	createdAt: tz('created_at'),
	updatedAt: tz('updated_at'),
	name: text('name'),
	uri: text('uri'),
	icon: text('icon'),
	contacts: text('contacts').array(),
	tos: text('tos'),
	policy: text('policy'),
	softwareId: text('software_id'),
	softwareVersion: text('software_version'),
	softwareStatement: text('software_statement'),
	redirectUris: text('redirect_uris').array().notNull(),
	postLogoutRedirectUris: text('post_logout_redirect_uris').array(),
	backchannelLogoutUri: text('backchannel_logout_uri'),
	backchannelLogoutSessionRequired: boolean('backchannel_logout_session_required'),
	tokenEndpointAuthMethod: text('token_endpoint_auth_method'),
	applicationType: text('application_type'),
	jwks: text('jwks'),
	jwksUri: text('jwks_uri'),
	grantTypes: text('grant_types').array(),
	responseTypes: text('response_types').array(),
	requirePKCE: boolean('require_pkce'),
	dpopBoundAccessTokens: boolean('dpop_bound_access_tokens').default(false),
	referenceId: text('reference_id'),
	metadata: jsonb('metadata')
});

// A protected API tokens can be issued for. There is one row, `<origin>/mcp`, written by
// Better Auth at startup from the plugin's `resources` option; its identifier is the `aud`
// of every access token this server issues.
export const oauthResource = pgTable('oauth_resource', {
	id: text('id').primaryKey(),
	identifier: text('identifier').notNull().unique(),
	name: text('name').notNull(),
	accessTokenTtl: integer('access_token_ttl'),
	refreshTokenTtl: integer('refresh_token_ttl'),
	signingAlgorithm: text('signing_algorithm'),
	signingKeyId: text('signing_key_id'),
	allowedScopes: text('allowed_scopes').array(),
	customClaims: jsonb('custom_claims'),
	dpopBoundAccessTokensRequired: boolean('dpop_bound_access_tokens_required').default(false),
	disabled: boolean('disabled').default(false),
	createdAt: tz('created_at'),
	updatedAt: tz('updated_at'),
	policyVersion: integer('policy_version').default(1),
	metadata: jsonb('metadata')
});

// Which client may ask for which resource. With `enforcePerClientResources` on (the
// default, and left on) a client can only get a token for a resource it is linked to, and
// the MCP plugin links every client it registers to `/mcp`.
export const oauthClientResource = pgTable(
	'oauth_client_resource',
	{
		id: text('id').primaryKey(),
		clientId: text('client_id')
			.notNull()
			.references(() => oauthClient.clientId, { onDelete: 'cascade' }),
		resourceId: text('resource_id')
			.notNull()
			.references(() => oauthResource.identifier, { onDelete: 'cascade' }),
		metadata: jsonb('metadata'),
		createdAt: tz('created_at')
	},
	(t) => [
		uniqueIndex('oauth_client_resource_client_resource_key').on(t.clientId, t.resourceId),
		index('oauth_client_resource_resource_idx').on(t.resourceId)
	]
);

// Refresh tokens are stored hashed, rotate on every use, and revoke the whole family when a
// rotated one is replayed. `user_id` cascades: deleting an account ends every grant it made.
export const oauthRefreshToken = pgTable(
	'oauth_refresh_token',
	{
		id: text('id').primaryKey(),
		token: text('token').notNull().unique(),
		clientId: text('client_id')
			.notNull()
			.references(() => oauthClient.clientId, { onDelete: 'cascade' }),
		sessionId: text('session_id').references(() => session.id, { onDelete: 'set null' }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		referenceId: text('reference_id'),
		authorizationCodeId: text('authorization_code_id'),
		resources: text('resources').array(),
		requestedUserInfoClaims: text('requested_user_info_claims').array(),
		expiresAt: tz('expires_at').notNull(),
		createdAt: tz('created_at').notNull(),
		revoked: tz('revoked'),
		rotatedAt: tz('rotated_at'),
		rotationReplayResponse: text('rotation_replay_response'),
		rotationReplayExpiresAt: tz('rotation_replay_expires_at'),
		authTime: tz('auth_time'),
		confirmation: jsonb('confirmation'),
		scopes: text('scopes').array().notNull()
	},
	(t) => [
		index('oauth_refresh_token_client_idx').on(t.clientId),
		index('oauth_refresh_token_user_idx').on(t.userId),
		index('oauth_refresh_token_session_idx').on(t.sessionId),
		index('oauth_refresh_token_code_idx').on(t.authorizationCodeId)
	]
);

// Opaque access tokens only. `/mcp` tokens are JWTs and are never stored, so this table is
// expected to stay empty; it exists because the provider reads and writes it when a client
// asks for a token with no resource, and a missing table would turn that into a 500.
export const oauthAccessToken = pgTable(
	'oauth_access_token',
	{
		id: text('id').primaryKey(),
		token: text('token').notNull().unique(),
		clientId: text('client_id')
			.notNull()
			.references(() => oauthClient.clientId, { onDelete: 'cascade' }),
		sessionId: text('session_id').references(() => session.id, { onDelete: 'set null' }),
		userId: text('user_id').references(() => user.id, { onDelete: 'cascade' }),
		referenceId: text('reference_id'),
		authorizationCodeId: text('authorization_code_id'),
		resources: text('resources').array(),
		requestedUserInfoClaims: text('requested_user_info_claims').array(),
		refreshId: text('refresh_id').references(() => oauthRefreshToken.id, {
			onDelete: 'cascade'
		}),
		expiresAt: tz('expires_at').notNull(),
		createdAt: tz('created_at').notNull(),
		revoked: tz('revoked'),
		confirmation: jsonb('confirmation'),
		scopes: text('scopes').array().notNull()
	},
	(t) => [
		index('oauth_access_token_client_idx').on(t.clientId),
		index('oauth_access_token_user_idx').on(t.userId),
		index('oauth_access_token_session_idx').on(t.sessionId),
		index('oauth_access_token_code_idx').on(t.authorizationCodeId),
		index('oauth_access_token_refresh_idx').on(t.refreshId)
	]
);

// What a user agreed to hand a client: the scopes, per client. Better Auth uses it only to
// decide whether the consent page can be skipped on a later authorization; which universes
// a client reaches is `mcp_grant` below, and that table, not this one, decides access.
export const oauthConsent = pgTable(
	'oauth_consent',
	{
		id: text('id').primaryKey(),
		clientId: text('client_id')
			.notNull()
			.references(() => oauthClient.clientId, { onDelete: 'cascade' }),
		userId: text('user_id').references(() => user.id, { onDelete: 'cascade' }),
		referenceId: text('reference_id'),
		resources: text('resources').array(),
		requestedUserInfoClaims: text('requested_user_info_claims').array(),
		scopes: text('scopes').array().notNull(),
		createdAt: tz('created_at').notNull(),
		updatedAt: tz('updated_at').notNull()
	},
	(t) => [
		index('oauth_consent_client_idx').on(t.clientId),
		index('oauth_consent_user_idx').on(t.userId)
	]
);

// One row per `private_key_jwt` assertion, so each can be used once. No MCP client here
// authenticates that way (they are all public clients with PKCE), but the plugin writes it.
export const oauthClientAssertion = pgTable('oauth_client_assertion', {
	id: text('id').primaryKey(),
	expiresAt: tz('expires_at').notNull()
});

// LOR-1246: which universes a connected assistant reaches, and with which scopes. This is
// ours, not Better Auth's, and it is the one place that decides what an `/mcp` token may
// touch: a token only proves who the user is, which client holds it and which scopes the
// user accepted, and `resolveMcpPrincipal` joins it to these rows on every request, so
// deleting a row cuts that universe off at once, without waiting for the token to expire.
//
// One row per (user, client, universe) rather than one per consent, on purpose, for
// LOR-1250: revoking a single universe from settings is `delete ... where universe_id = $1`
// and leaves the client connected to the others, and listing "connected assistants" for a
// universe is one indexed read. The scopes sit on the row, not on the client, so a later
// screen can narrow one universe without touching another; today the consent page writes
// the same scopes to every universe the GM picked.
//
// `client_id` is the OAuth client's own id (the metadata document URL), with a cascade, so
// deleting a client from Better Auth's side takes its grants with it. `universe_id` cascades
// too: a deleted universe has no assistants connected to it. `user_id` cascades with the
// account.
export const mcpGrant = pgTable(
	'mcp_grant',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		clientId: text('client_id')
			.notNull()
			.references(() => oauthClient.clientId, { onDelete: 'cascade' }),
		universeId: uuid('universe_id')
			.notNull()
			.references(() => universe.id, { onDelete: 'cascade' }),
		// A subset of `canon:read`, `canon:propose` and `session:submit`, checked by the writer
		// (`replaceMcpGrants` in `packages/db/src/queries/mcp-grants.ts`) against the one list of scope names. Not an
		// enum: a fourth scope would otherwise be a migration for every deployment, and the list
		// is the application's.
		scopes: text('scopes').array().notNull(),
		createdAt: tz('created_at').notNull().defaultNow(),
		updatedAt: tz('updated_at').notNull().defaultNow()
	},
	(t) => [
		unique('mcp_grant_user_client_universe_key').on(t.userId, t.clientId, t.universeId),
		index('mcp_grant_universe_idx').on(t.universeId),
		index('mcp_grant_client_idx').on(t.clientId),
		check('mcp_grant_scopes_not_empty', sql`cardinality(${t.scopes}) > 0`)
	]
);

// LOR-1315: one row per tool call an assistant makes over `/mcp`: who, which client, which tool,
// which universe, how long, how it ended. It serves two readers. The per-connection rate limit
// counts the rows of the last minute (`admitMcpCall`), so the limit lives in the database and
// holds across a restart or a second replica, which a counter in memory would not. A call's row
// is written when it is admitted (outcome `in_flight`) and finished when it ends, so a burst of
// parallel calls is counted as it arrives. An `in_flight` row older than a few minutes is a call
// whose process died or whose finishing write failed: a reader treats it as crashed (nothing
// sweeps it), and it stops counting against the limit when it leaves the window. A call the limit turns away
// writes nothing, so a flood cannot grow the table the limiter reads. And usage
// ("what do connected assistants do, and in which world") is one indexed read, as `model_call`
// is for Canonry's own models; this is not `model_call` because there is no provider, model or
// price here: the generation happens in the GM's assistant, on the GM's own terms (design,
// "Cost").
//
// **No canon text, ever.** No argument, no result, no entry name, no error message: the tool's
// input and output are the GM's world and this table is read by whoever reads usage. `tool` is
// a registry name, `error_code` is one of a closed list, and `client_name` is what the client's
// own metadata document called itself (the name an `mcp:<name>` proposal origin carries too),
// kept on the row because the client can be deleted and the history should still say who it was.
//
// `user_id` and `universe_id` set null rather than cascade, for the reason `model_call` states:
// deleting an account or a universe must not rewrite what was used, and a deletion request wants
// the person unlinked, not the arithmetic changed. `universe_id` is also null for a call that was
// refused before a universe was resolved. `client_id` is the OAuth client's id as text, not a
// foreign key: the history outlives the client.
export const mcpCall = pgTable(
	'mcp_call',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
		clientId: text('client_id').notNull(),
		clientName: text('client_name'),
		universeId: uuid('universe_id').references(() => universe.id, { onDelete: 'set null' }),
		tool: text('tool').notNull(),
		outcome: mcpCallOutcomeEnum('outcome').notNull().default('in_flight'),
		errorCode: text('error_code'),
		durationMs: integer('duration_ms').notNull().default(0),
		createdAt: tz('created_at').notNull().defaultNow()
	},
	(t) => [
		// The rate limit's read: one connection's calls in the last minute.
		index('mcp_call_connection_created_idx').on(t.userId, t.clientId, t.createdAt),
		index('mcp_call_universe_created_idx').on(t.universeId, t.createdAt)
	]
);
