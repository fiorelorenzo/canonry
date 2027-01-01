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
	// The product this site links to (LOR-2255); `#lib/app-urls.ts` has the default.
	PUBLIC_APP_ORIGIN: { public: true, schema: (input) => input },
	RESEND_API_KEY: { schema: (input) => input },
	MAIL_FROM: { schema: (input) => input }
});
