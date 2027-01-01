/**
 * `/settings/keys`: bring your own key (SPEC.md §15, decision F3 = C/B - the settings
 * panel the contextual sentence links to). Issue #90.
 *
 * Every action re-checks `locals.user` at its own top: SvelteKit runs a form action
 * before any layout `load`, so a page-level `load` guard alone would not cover a POST
 * (the same rule `#lib/server/admin.ts`'s doc comment states for /admin's own actions).
 */
import { fail } from '@sveltejs/kit';
import { isTextKeyProvider, ownTextKeysEnabled } from '@canonry/ai';
import { messages } from '#lib/i18n/index.ts';
import {
	addOrReplaceKey,
	BYO_KEY_PROVIDERS,
	checkKey,
	isByoKeyProvider,
	listKeysForUser,
	refusalsPaused,
	removeKey,
	setKeyActive
} from '#lib/server/billing/keys.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	/** LOR-1695: whether a saved text key is used on this deployment at all. */
	const ownTextKeys = ownTextKeysEnabled();
	if (!locals.user) return { signedIn: false as const, keys: [], ownTextKeys };

	const [keys, paused] = await Promise.all([
		listKeysForUser(locals.user.id),
		ownTextKeys ? refusalsPaused(locals.user.id) : false
	]);
	return {
		signedIn: true as const,
		ownTextKeys,
		paused,
		/** Only keys this deployment would use are asked for; a saved one stays listed, to be
		 * removed (LOR-2267). Nothing is drawn with a Replicate key since LOR-2265. */
		providers: BYO_KEY_PROVIDERS.filter(
			(provider) =>
				keys.some((key) => key.provider === provider) ||
				(provider !== 'replicate' && (ownTextKeys || !isTextKeyProvider(provider)))
		),
		keys: keys.map((key) => ({
			provider: key.provider,
			lastFour: key.lastFour,
			active: key.active,
			createdAt: key.createdAt,
			lastUsedAt: key.lastUsedAt,
			failedAt: key.failedAt,
			failedStatus: key.failedStatus,
			verifiedAt: key.verifiedAt,
			heldUntil: key.retryAfter && key.retryAfter > new Date() ? key.retryAfter : null,
			text: isTextKeyProvider(key.provider)
		}))
	};
};

function requireProvider(formData: FormData): string | null {
	const provider = formData.get('provider');
	if (typeof provider !== 'string' || !isByoKeyProvider(provider)) return null;
	return provider;
}

export const actions: Actions = {
	add: async ({ request, locals }) => {
		const t = messages(locals.locale).settings.keys;
		if (!locals.user) return fail(401, { error: t.addSignInRequired });

		const formData = await request.formData();
		const provider = requireProvider(formData);
		if (!provider) {
			return fail(400, { error: t.addPickProvider });
		}
		const apiKey = formData.get('apiKey');
		if (typeof apiKey !== 'string' || apiKey.trim().length === 0) {
			return fail(400, { error: t.addPasteKey, provider });
		}
		// `encryptApiKey` refuses a shorter one: no provider's key is.
		if (apiKey.trim().length < 8) return fail(400, { error: t.addKeyTooShort, provider });

		let stored;
		try {
			stored = await addOrReplaceKey(locals.user.id, provider, apiKey.trim());
		} catch (err) {
			// A misconfigured BYO_KEY_ENCRYPTION_KEY, or the database: the log says which. The
			// page never repeats server text, and the key submitted appears in neither.
			console.error('settings/keys: could not save a key:', err);
			return fail(500, { error: t.addSaveFailedFallback, provider });
		}
		const check = await checkKey(locals.user.id, provider);
		return { saved: true, provider, lastFour: stored.lastFour, check };
	},

	test: async ({ request, locals }) => {
		const t = messages(locals.locale).settings.keys;
		if (!locals.user) return fail(401, { error: t.toggleSignInRequired });

		const provider = requireProvider(await request.formData());
		if (!provider) return fail(400, { error: t.unknownProvider });

		return { tested: true, provider, check: await checkKey(locals.user.id, provider) };
	},

	toggle: async ({ request, locals }) => {
		const t = messages(locals.locale).settings.keys;
		if (!locals.user) return fail(401, { error: t.toggleSignInRequired });

		const formData = await request.formData();
		const provider = requireProvider(formData);
		if (!provider) return fail(400, { error: t.unknownProvider });
		const active = formData.get('active') === 'true';

		await setKeyActive(locals.user.id, provider, active);
		return { toggled: true, provider, active };
	},

	remove: async ({ request, locals }) => {
		const t = messages(locals.locale).settings.keys;
		if (!locals.user) return fail(401, { error: t.removeSignInRequired });

		const formData = await request.formData();
		const provider = requireProvider(formData);
		if (!provider) return fail(400, { error: t.unknownProvider });

		await removeKey(locals.user.id, provider);
		return { removed: true, provider };
	}
};
