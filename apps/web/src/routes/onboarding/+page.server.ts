/**
 * The first screen (LOR-1598): from an account to a world with something true in it, the
 * shortest way there is. One sentence becomes the world's first entry, word for word, and is
 * read the way any entry is; or notes go to the one import; or the world starts from an
 * indexed one, or empty. `?universe=` is the same screen for a world that exists and has
 * nothing in it yet.
 *
 * Nothing is made without a click, nothing is written that the GM did not type, and none of it
 * needs generation on. A new world for notes is created only by "Start the import", and taken
 * back if the job is refused.
 */
import { error, fail, redirect } from '@sveltejs/kit';
import { eq, listEntityKindsForUniverse, universeAccessBySlug } from '@canonry/db';
import { universe } from '@canonry/db/schema';
import { UPLOAD_ACCEPT_ATTRIBUTE } from '@canonry/import';
import { messages, type Locale } from '#lib/i18n/index.ts';
import { KindCatalogue, shippedKindViews, toKindViews } from '#lib/kinds.ts';
import { db } from '#lib/server/db.ts';
import { arrivesLarge } from '#lib/server/body-limit.ts';
import {
	intakeData,
	previewAgain,
	previewUpload,
	startImport,
	turnGenerationOn,
	type ImportStep
} from '#lib/server/import-flow.ts';
import { createWrittenEntry } from '#lib/server/new-entry.ts';
import { createOnboardingUniverse, findPreIndexedBaseUniverse } from '#lib/server/onboarding.ts';
import { newEntryName } from '../w/[universe]/entries/new/name.ts';
import type { Actions, PageServerLoad } from './$types';
import { entryOverLimit, overLimit } from '#lib/server/over-limit.ts';
import { MAX_NAME_CHARS } from '#lib/bounds.ts';

/** The world named by `?universe=`, for an account that may write in it. */
async function existingWorld(url: URL, userId: string, locale: Locale) {
	const slug = url.searchParams.get('universe');
	if (!slug) return null;
	const access = await universeAccessBySlug(db(), slug, userId);
	if (!access) error(404, `No world named "${slug}"`);
	if (access.role === 'viewer') error(403, messages(locale).import.existing.viewerNotice);
	return access.universe;
}

async function signedIn(locals: App.Locals, url: URL) {
	if (!locals.user) redirect(303, '/auth/sign-in');
	const { id, name } = locals.user;
	const world = await existingWorld(url, id, locals.locale);
	return { userId: id, userName: name, world, t: messages(locals.locale).import.start };
}

export const load: PageServerLoad = async ({ locals, url }) => {
	const { userName, world, t } = await signedIn(locals, url);
	const base = world ? null : await findPreIndexedBaseUniverse(db());

	return {
		world: world ? { slug: world.slug, name: world.name } : null,
		defaultName: t.defaultName(userName),
		kinds: world
			? toKindViews(await listEntityKindsForUniverse(db(), world.id))
			: shippedKindViews(),
		preIndexedBase: base ? { name: base.name } : null,
		uploadAccept: UPLOAD_ACCEPT_ATTRIBUTE,
		...intakeData()
	};
};

/** Who is importing here: a world not made yet has generation on. */
async function importer(locals: App.Locals, url: URL) {
	const { userId, world } = await signedIn(locals, url);
	return {
		world,
		universeId: world?.id,
		userId,
		locale: locals.locale,
		generation: world?.aiEnabled ?? true
	};
}

const answer = (step: ImportStep) =>
	step.ok ? step.preview : fail(step.status, { ...step.preview, error: step.error });

export const actions: Actions = {
	/** The sentence, as the world's first entry. */
	open: async ({ request, url, locals }) => {
		const { userId, world, t } = await signedIn(locals, url);
		const form = await request.formData();
		const sentence = String(form.get('sentence') ?? '').trim();
		const name = world ? world.name : newEntryName(form.get('name'));
		const refuse = (status: number, openError: string) =>
			fail(status, { openError, sentence, name });
		if (!name) return refuse(400, t.errors.nameRequired);
		if (!sentence) return refuse(400, t.errors.sentenceRequired);
		const over =
			overLimit(locals.locale, MAX_NAME_CHARS, name) ?? entryOverLimit(locals.locale, sentence);
		if (over) return refuse(400, over);

		const kind = String(form.get('kind') ?? '');
		const views = world
			? toKindViews(await listEntityKindsForUniverse(db(), world.id))
			: shippedKindViews();
		if (!new KindCatalogue(views, locals.locale).isBrowsable(kind)) {
			return refuse(400, messages(locals.locale).universe.index.newEntry.typeRequiredError);
		}

		const into =
			world ?? (await createOnboardingUniverse(db(), { userId, name, kind: 'homebrew' }));
		const made = await createWrittenEntry(db(), {
			universeId: into.id,
			type: kind,
			name,
			body: sentence,
			userId,
			locale: locals.locale
		});
		if ('existing' in made) {
			return refuse(
				409,
				messages(locals.locale).universe.index.newEntry.exists(made.existing.name)
			);
		}
		redirect(303, `/w/${into.slug}/e/${made.created.slug}`);
	},

	empty: async ({ request, url, locals }) => {
		const { userId, world, t } = await signedIn(locals, url);
		if (world) redirect(303, `/w/${world.slug}`);
		const name = newEntryName((await request.formData()).get('name'));
		if (!name) return fail(400, { openError: t.errors.nameRequired });
		const over = overLimit(locals.locale, MAX_NAME_CHARS, name);
		if (over) return fail(400, { openError: over });
		const created = await createOnboardingUniverse(db(), { userId, name, kind: 'homebrew' });
		redirect(303, `/w/${created.slug}`);
	},

	preindexed: async ({ request, url, locals }) => {
		const { userId, t } = await signedIn(locals, url);
		const name = newEntryName((await request.formData()).get('name'));
		if (!name) return fail(400, { openError: t.errors.nameRequired });
		const base = await findPreIndexedBaseUniverse(db());
		if (!base) return fail(400, { openError: t.preindexed.notConfigured });
		const created = await createOnboardingUniverse(db(), {
			userId,
			name,
			kind: 'derived',
			baseUniverseId: base.id
		});
		redirect(303, `/w/${created.slug}`);
	},

	upload: async ({ request, url, locals }) => {
		const who = await importer(locals, url);
		const placeHeld = arrivesLarge(request);
		return answer(await previewUpload(await request.formData(), { ...who, placeHeld }));
	},

	confirm: async ({ request, url, locals }) => {
		const who = await importer(locals, url);
		return answer(await previewAgain(await request.formData(), who));
	},

	turnOn: async ({ request, url, locals }) => {
		const who = await importer(locals, url);
		if (who.world) await turnGenerationOn(db(), who.world.id);
		return answer(await previewAgain(await request.formData(), { ...who, generation: true }));
	},

	start: async ({ request, url, locals }) => {
		const { userId, world, t, userName } = await signedIn(locals, url);
		const form = await request.formData();
		const name = newEntryName(form.get('worldName')) || t.defaultName(userName);
		let slug = world?.slug;
		const started = await startImport(form, {
			userId,
			locale: locals.locale,
			generation: world?.aiEnabled ?? true,
			universeId: world?.id,
			target: async () => {
				if (world) return { universeId: world.id };
				const created = await createOnboardingUniverse(db(), { userId, name, kind: 'homebrew' });
				slug = created.slug;
				return {
					universeId: created.id,
					discard: async () => {
						await db().delete(universe).where(eq(universe.id, created.id));
					}
				};
			}
		});
		if (!started.ok) return fail(started.status, { ...started.preview, error: started.error });
		redirect(303, `/w/${slug}/import/${started.jobId}`);
	}
};
