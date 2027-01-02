import { defineEnvVars } from '@sveltejs/kit/env';

// Every key is optional, exactly as `$env/dynamic/private` was: a missing value reads as
// `undefined` and each call site decides what that means (a pointed error, a `/healthz` that
// reports the dependency down, a build that needs none of them). A key read anywhere through
// `#lib/server/runtime-env.ts` has to be listed here, because SvelteKit 3 only exposes the
// variables a project declares.
export const variables = defineEnvVars({
	DATABASE_URL: { schema: (input) => input },
	APP_VERSION: { schema: (input) => input },
	APP_COMMIT: { schema: (input) => input },
	STAFF_EMAILS: { schema: (input) => input },
	BETTER_AUTH_URL: { schema: (input) => input },
	ORIGIN: { schema: (input) => input },
	// The public site this app links to (LOR-2255): production's unless a stack says otherwise.
	PUBLIC_SITE_ORIGIN: {
		public: true,
		schema: (input) => (input || 'https://canonry.io').replace(/\/+$/, '')
	},
	BETTER_AUTH_SECRET: { schema: (input) => input },
	CIMD_DEV_ROUTES: { schema: (input) => input },
	BYO_KEY_ENCRYPTION_KEY: { schema: (input) => input },
	COPILOT_DEV_MOCK_MODEL: { schema: (input) => input },
	PRE_INDEXED_BASE_UNIVERSE_SLUG: { schema: (input) => input },
	IMPORT_ROOT: { schema: (input) => input },
	MEDIA_ROOT: { schema: (input) => input },
	// LOR-1263: recording played sessions, off unless exactly `on`, and the key that encrypts it.
	SESSION_RECORDING: { schema: (input) => input },
	RECORDINGS_ENCRYPTION_KEY: { schema: (input) => input },
	AI_GATEWAY_API_KEY: { schema: (input) => input },
	AI_GATEWAY_BASE_URL: { schema: (input) => input },
	ELEVENLABS_API_KEY: { schema: (input) => input },
	// LOR-2292: sounds made on our own server by the sound worker, off unless exactly `on`.
	LOCAL_SOUND: { schema: (input) => input },
	RESEND_API_KEY: { schema: (input) => input },
	MAIL_FROM: { schema: (input) => input },
	STRIPE_SECRET_KEY: { schema: (input) => input },
	STRIPE_WEBHOOK_SECRET: { schema: (input) => input },
	GITHUB_CLIENT_ID: { schema: (input) => input },
	GITHUB_CLIENT_SECRET: { schema: (input) => input },
	GOOGLE_CLIENT_ID: { schema: (input) => input },
	GOOGLE_CLIENT_SECRET: { schema: (input) => input }
});
