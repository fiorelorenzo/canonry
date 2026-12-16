/**
 * The browser half of Better Auth (issue #86). No `baseURL` - the client talks to the
 * same origin the page was served from, which is where `hooks.server.ts`'s
 * `svelteKitHandler` already intercepts `/api/auth/*`, so there is nothing to point at
 * a second host in any of the environments this app runs in (dev, preview, prod).
 */
import { oauthProviderClient } from '@better-auth/oauth-provider/client';
import { createAuthClient } from 'better-auth/svelte';

/**
 * `oauthProviderClient` (LOR-1246) is what lets a social sign-in started in the middle of an
 * MCP client's authorization carry on to the consent page afterwards: it adds the signed
 * authorization request in the page's URL to the sign-in call. Everywhere else it does nothing.
 */
export const authClient = createAuthClient({ plugins: [oauthProviderClient()] });
