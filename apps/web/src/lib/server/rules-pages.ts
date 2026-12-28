/**
 * What the screens of a world's rules pages share (LOR-2092). A viewer never gets this far
 * (`route-gate.ts`); a stranger gets the world's own 404.
 */
import { error } from '@sveltejs/kit';
import {
	getRulesPage,
	heldRulesPageIds,
	universeAccessBySlug,
	type Db,
	type RulesPageListRow
} from '@canonry/db';
import { importJobRulesPages, MAX_RULES_PAGE_CHARS } from '@canonry/import';
import { MAX_NAME_CHARS } from '#lib/bounds.ts';
import { messages, type Locale } from '#lib/i18n/index.ts';
import { db } from './db.ts';
import { asUuid } from './uuid.ts';

export async function rulesWorld(locals: App.Locals, universeSlug: string) {
	const t = messages(locals.locale).entry.errors;
	if (!locals.user) error(404, t.universeNotFound(universeSlug));
	const conn = db();
	const access = await universeAccessBySlug(conn, universeSlug, locals.user.id);
	if (!access) error(404, t.universeNotFound(universeSlug));
	return { conn, world: access.universe };
}

/** The page an address names, or a 404 when the world has none by it. */
export async function rulesPageAt(locals: App.Locals, params: { universe: string; id: string }) {
	const { conn, world } = await rulesWorld(locals, params.universe);
	const id = asUuid(params.id);
	const page = id && (await getRulesPage(conn, world.id, id));
	if (!page) error(404, messages(locals.locale).rules.notFound);
	return { conn, world, page };
}

/** Where a page's text is from: the file an import read it in, or the GM. A source that knows a
 * page by an id of its own leaves no file name to say. */
export function provenance(
	locale: Locale,
	page: Pick<RulesPageListRow, 'origin' | 'externalId'>
): string {
	const t = messages(locale).rules;
	if (page.origin === 'gm') return t.writtenByYou;
	const file = page.externalId?.split('/').at(-1);
	return file && /\.[a-z0-9]{1,8}$/i.test(file) ? t.fromFile(file) : t.fromImport;
}

/** The fields of the editor's form, as they are stored: one line of title, `\n` line ends. */
export function rulesFields(form: FormData): { title: string; body: string } {
	const text = (name: string) => {
		const value = form.get(name);
		return typeof value === 'string' ? value : '';
	};
	return {
		title: text('title').replace(/\s+/g, ' ').trim(),
		body: text('body').replace(/\r\n?/g, '\n')
	};
}

/** Why the fields cannot be saved, or null. A title an import made longer may stay. */
export function rulesRefusal(
	locale: Locale,
	{ title, body }: { title: string; body: string },
	current = ''
): string | null {
	const t = messages(locale).rules;
	if (!title) return t.titleRequired;
	if (title.length > Math.max(MAX_NAME_CHARS, current.length)) {
		return t.titleTooLong(MAX_NAME_CHARS);
	}
	return body.length > MAX_RULES_PAGE_CHARS ? t.bodyTooLong(MAX_RULES_PAGE_CHARS) : null;
}

/** What an import's result says of the rules pages, with no id for a page the world no longer
 * has: its title is then no link. */
export async function importRulesReport(
	conn: Db,
	job: { universeId: string; checkpoint: unknown }
) {
	const report = importJobRulesPages(job.checkpoint);
	const pages = [report.kept, report.updated, report.edited, report.left].flat();
	const ids = pages.flatMap((page) => page.id ?? []);
	const held = await heldRulesPageIds(conn, job.universeId, ids);
	for (const page of pages) {
		if (page.id && !held.has(page.id)) delete page.id;
	}
	return report;
}
