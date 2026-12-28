/**
 * LOR-2092: a rules page as the table screen may hold it. The players may see that screen and a
 * rules page is the GM's alone, so its view is loaded with its name and no more, and the text
 * comes with a press.
 */
import { error } from '@sveltejs/kit';
import { getRulesPage } from '@canonry/db';
import { messages } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { asUuid } from '#lib/server/uuid.ts';
import { requireTableAccess } from './guard.js';

export async function tableRulesPage(event: Parameters<typeof requireTableAccess>[0], id: string) {
	const access = await requireTableAccess(event);
	const uuid = asUuid(id);
	const page = uuid && (await getRulesPage(db(), access.universe.id, uuid));
	if (!page) error(404, messages(event.locals.locale).rules.notFound);
	return page;
}
