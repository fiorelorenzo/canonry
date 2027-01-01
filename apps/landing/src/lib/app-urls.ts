/**
 * Every address of the product this site links to, on the origin of the stack's own product:
 * production's when none is declared. Plain TypeScript, because node loads it too (the launch
 * mail scripts and the link check), where `$app/env/public` does not exist.
 */
export function appUrls(origin: string | undefined) {
	const base = (origin || 'https://app.canonry.io').replace(/\/+$/, '');
	return {
		signUp: `${base}/auth/sign-up`,
		signIn: `${base}/auth/sign-in`,
		privacy: `${base}/privacy`,
		sampleWorld: `${base}/p/valdoria-reach`
	};
}
