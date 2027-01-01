/**
 * A new entry from its name, its kind and the GM's own words (LOR-1597, LOR-1598), for the
 * two pages that make one: `/w/[universe]/entries/new` and the first screen.
 *
 * A name or an alias an entry already goes by creates nothing. Writing the text goes through
 * `saveEntityBody` and the save job, the same one write path the editor uses (guardrail 2). An
 * entry with no text is only indexed (#703).
 */
import { createEntityUnlessNamed, gmMentionTargets, saveEntityBody, type Db } from '@canonry/db';
import { scheduleCanonSaveJob, scheduleEntityIndexJob } from '#lib/server/jobs/index.ts';
import type { Locale } from '#lib/i18n/index.ts';
import { normalizeMentions } from '#lib/markdown.ts';

export async function createWrittenEntry(
	db: Db,
	input: {
		universeId: string;
		type: string;
		name: string;
		body: string;
		userId: string;
		locale: Locale;
		/** False keeps the save's check, which costs credits, from running: the text is indexed. */
		check?: boolean;
	}
) {
	const targets = await gmMentionTargets(db, input.universeId);
	const body = normalizeMentions(input.body.replace(/\r\n/g, '\n'), targets, null);
	const made = await createEntityUnlessNamed(db, {
		universeId: input.universeId,
		type: input.type,
		name: input.name
	});
	if ('existing' in made) return made;

	const { created } = made;
	const job = {
		universeId: input.universeId,
		entityId: created.id,
		entityName: created.name,
		userId: input.userId,
		locale: input.locale
	};
	if (!body.trim()) {
		scheduleEntityIndexJob(job);
		return { created, written: false as const };
	}
	const saved = await saveEntityBody(db, {
		universeId: input.universeId,
		entityId: created.id,
		entityName: created.name,
		entityAliases: created.aliases,
		authorUserId: input.userId,
		body,
		current: { language: created.language, languageSource: created.languageSource }
	});
	if (input.check === false) scheduleEntityIndexJob(job);
	else {
		scheduleCanonSaveJob({
			...job,
			oldBody: '',
			newBody: body,
			triggerRevisionId: saved.revisionId
		});
	}
	return { created, written: true as const };
}
