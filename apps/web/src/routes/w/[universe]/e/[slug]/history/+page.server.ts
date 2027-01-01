/**
 * LOR-1605: the history of one entry. Every version with who wrote it, the changes between any
 * two, and a version brought back as a new one, which is an edit like any other: no version is
 * ever changed or removed, and players keep what they read until the GM reveals it again.
 */
import { error, fail } from '@sveltejs/kit';
import {
	EntityBodyChangedError,
	entityWithKindBySlug,
	historyFor,
	universeAccessBySlug
} from '@canonry/db';
import { normalizeAliases, opensFenced, type EntityAlias } from '@canonry/lang';
import { proseDiff } from '#lib/components/proposals/proseDiff.ts';
import { messages } from '#lib/i18n/index.ts';
import { stripMentionSyntax } from '#lib/markdown.ts';
import { db } from '#lib/server/db.ts';
import { writeEntryText } from '#lib/server/entry-save.ts';
import { savePriceCeiling } from '#lib/server/entry-review.ts';
import type { Actions, PageServerLoad } from './$types';

async function loadHistory(locals: App.Locals, params: { universe: string; slug: string }) {
	const t = messages(locals.locale).entry.errors;
	if (!locals.user) error(404, t.universeNotFound(params.universe));
	const conn = db();
	const access = await universeAccessBySlug(conn, params.universe, locals.user.id);
	if (!access) error(404, t.universeNotFound(params.universe));
	const entry = await entityWithKindBySlug(conn, access.universe.id, params.slug);
	if (!entry) error(404, t.entryNotFound(params.slug, access.universe.name));
	return {
		conn,
		world: access.universe,
		entry,
		// Newest first; versions are numbered from the oldest, which is 1.
		history: await historyFor(conn, entry.id),
		userId: locals.user.id
	};
}

const words = (version: { body: string; aliases: EntityAlias[] }): string =>
	JSON.stringify([version.body, version.aliases]);

const names = (aliases: EntityAlias[]): string => aliases.map((alias) => alias.text).join(', ');

export const load: PageServerLoad = async ({ params, url, locals }) => {
	const { conn, world, entry, history } = await loadHistory(locals, params);
	const count = history.length;
	const numbered = history.map((row, index) => ({ ...row, n: count - index }));

	const asked = (name: string, fallback: number) => {
		const n = Number(url.searchParams.get(name) ?? fallback);
		return Number.isInteger(n) && n >= 1 && n <= count ? n : fallback;
	};
	const picked = numbered.find((row) => String(row.n) === url.searchParams.get('restore'));
	const to = asked('to', count);
	const from = asked('from', Math.max(1, to - 1));
	const at = (n: number) => numbered[count - n]!;

	const current = words(entry);
	// Texts are matched from the oldest up: at each, the two nearest older versions with the same
	// one are enough to skip the one just before.
	const said = history.map((row) => row.body);
	const sameAs = new Array<number | null>(count).fill(null);
	const older = new Map<string, number[]>();
	for (let index = count - 1; index >= 0; index--) {
		const nearest = older.get(said[index]!) ?? [];
		const found = nearest.find((at) => at > index + 1);
		if (found !== undefined) sameAs[index] = count - found;
		older.set(said[index]!, [index, ...nearest.slice(0, 1)]);
	}

	return {
		universe: { slug: world.slug, name: world.name },
		entry: { name: entry.name, slug: entry.slug },
		versions: numbered.map((row, index) => ({
			n: row.n,
			id: row.id,
			createdAt: row.createdAt,
			authorKind: row.authorKind,
			authorName: row.authorName,
			acceptedByName: row.acceptedByName,
			proposalId: row.proposalId,
			// An older version it reads the same as, the one just before aside: it was brought
			// back, or an edit returned to it.
			sameAs: sameAs[index]!,
			/** Reads as the entry does now, so there is nothing to restore. */
			isCurrent: words(row) === current,
			/** Bringing it back would put a sentence the GM now keeps secret in the open. */
			opensSecret: opensFenced(entry.body, row.body)
		})),
		// What bringing the picked version back would change, said before it is done.
		restore:
			picked && words(picked) !== current
				? {
						n: picked.n,
						id: picked.id,
						diff: proseDiff(stripMentionSyntax(entry.body), stripMentionSyntax(picked.body)),
						aliases:
							names(entry.aliases) === names(picked.aliases)
								? null
								: [names(entry.aliases), names(picked.aliases)],
						opensSecret: opensFenced(entry.body, picked.body)
					}
				: null,
		// RD9: a restore is read like a save. Nothing with generation off.
		savePrice: world.aiEnabled ? await savePriceCeiling(conn, locals.user!.id) : 0,
		// Whether the entry's newest version is what the page was drawn from.
		latest: history[0]?.id ?? null,
		compare:
			count < 2
				? null
				: {
						from,
						to,
						name: at(from).name === at(to).name ? null : [at(from).name, at(to).name],
						aliases:
							names(at(from).aliases) === names(at(to).aliases)
								? null
								: [names(at(from).aliases), names(at(to).aliases)],
						// Read as the entry reads, without the `[[ ]]` of a mention.
						diff: proseDiff(stripMentionSyntax(at(from).body), stripMentionSyntax(at(to).body))
					}
	};
};

export const actions: Actions = {
	/** A version's text brought back as the newest one. The entry keeps its name, and its other
	 * names unless `aliases` asks for the version's too. */
	restore: async ({ request, params, locals }) => {
		const { conn, world, entry, history, userId } = await loadHistory(locals, params);
		const data = await request.formData();
		const index = history.findIndex((row) => row.id === data.get('version'));
		if (index < 0) return fail(400, { changed: true });
		if (history[0]!.id !== data.get('latest')) return fail(409, { changed: true });
		const source = history[index]!;
		const restored = {
			body: source.body,
			aliases: data.get('aliases') ? source.aliases : entry.aliases
		};
		if (words(restored) === words(entry)) return fail(400, { changed: true });
		try {
			await writeEntryText(conn, {
				universeId: world.id,
				entry,
				parentRevisionId: history[0]!.id,
				body: restored.body,
				base: entry.body,
				userId,
				locale: locals.locale,
				authorKind: source.authorKind,
				aliases: normalizeAliases(restored.aliases, entry.name)
			});
		} catch (err) {
			if (err instanceof EntityBodyChangedError) return fail(409, { changed: true });
			throw err;
		}
		// `before` is the version to bring back to undo this.
		return {
			restored: { version: history.length - index, as: history.length + 1, before: history[0]!.id }
		};
	}
};
