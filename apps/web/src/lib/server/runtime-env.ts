import * as privateEnv from '$app/env/private';

/**
 * The declared private environment (`src/env.ts`) as the `process.env`-shaped record the
 * `read*Credentials(env)` helpers and the mail transport take. SvelteKit 3 has no
 * `$env/dynamic/private` object to hand them, and the module namespace is exactly that
 * record: one entry per declared variable, `undefined` when it is unset.
 */
export const env: NodeJS.ProcessEnv = privateEnv;
