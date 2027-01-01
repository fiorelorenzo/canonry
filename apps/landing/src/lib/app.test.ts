import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderLaunchEmail } from './server/launch-email.ts';

afterEach(() => {
	vi.doUnmock('$app/env/public');
	vi.unstubAllEnvs();
	vi.resetModules();
});

describe('the links to the product', () => {
	it.each([
		[undefined, 'https://app.canonry.io'],
		['', 'https://app.canonry.io'],
		['https://preview.canonry.io/', 'https://preview.canonry.io']
	])(
		'follow PUBLIC_APP_ORIGIN=%s, on the pages and in the launch mail',
		async (declared, origin) => {
			vi.resetModules();
			vi.doMock('$app/env/public', () => ({ PUBLIC_APP_ORIGIN: declared }));
			vi.stubEnv('PUBLIC_APP_ORIGIN', declared);
			const app = await import('./app.ts');

			expect({ ...app }).toEqual({
				APP_SIGN_UP_URL: `${origin}/auth/sign-up`,
				APP_SIGN_IN_URL: `${origin}/auth/sign-in`,
				APP_PRIVACY_URL: `${origin}/privacy`,
				APP_SAMPLE_WORLD_URL: `${origin}/p/valdoria-reach`
			});
			const mail = renderLaunchEmail({ token: 't', locale: 'en', origin: 'https://canonry.io' });
			expect(mail.text).toContain(`${origin}/auth/sign-up`);
		}
	);
});
