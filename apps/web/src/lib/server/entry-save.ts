/**
 * One write path for a GM's change to an entry's text (SPEC.md §5.1): the revision, the body and
 * its language in one transaction, then the job that reads it. The editor's save and a version
 * brought back from the history (LOR-1605) both go through here, so what one sets off the other
 * does too, and players keep what they read until the GM reveals again.
 */
import { gmMentionTargets, saveEntityBody, type Db } from '@canonry/db';
import type { AuthorKind } from '@canonry/db/schema';
import type { EntityAlias, Locale } from '@canonry/lang';
import { normalizeMentions } from '#lib/markdown.ts';
import { requestPreparation, scheduleCanonSaveJob } from '#lib/server/jobs/index.ts';

type SaveInput = Parameters<typeof saveEntityBody>[1];

export interface EntryTextWrite {
	universeId: string;
	/** The entry as it reads now, with the language state detection may or may not change. */
	entry: { id: string; name: string; aliases: EntityAlias[]; body: string } & SaveInput['current'];
	/** The revision this one follows. */
	parentRevisionId: string | undefined;
	/** The new text, as it was submitted or as the version held it. */
	body: string;
	/** What the writing started from: a save over anything else throws `EntityBodyChangedError`. */
	base: string;
	userId: string;
	locale: Locale;
	/** Set when a version is brought back: who wrote its words, and its other names. */
	authorKind?: AuthorKind;
	aliases?: EntityAlias[];
}

export async function writeEntryText(conn: Db, write: EntryTextWrite) {
	const { universeId, entry, userId, locale } = write;
	// Browsers submit a form field's newlines as CRLF; every body here uses `\n`. The mentions
	// are normalised against the entries that exist now (#105 acceptance).
	const body = normalizeMentions(
		write.body.replace(/\r\n/g, '\n'),
		await gmMentionTargets(conn, universeId),
		entry.language
	);
	const saved = await saveEntityBody(conn, {
		universeId,
		entityId: entry.id,
		entityName: entry.name,
		entityAliases: entry.aliases,
		parentRevisionId: write.parentRevisionId,
		authorUserId: userId,
		authorKind: write.authorKind,
		aliases: write.aliases,
		body,
		current: { language: entry.language, languageSource: entry.languageSource },
		expectedBody: write.base.replace(/\r\n/g, '\n')
	});

	// An entry that was empty and still is has nothing to read, and no job would ever answer for
	// it.
	const nothingToRead = entry.body === '' && body === '';
	if (!nothingToRead) {
		// Scheduled after the commit above, so the job reads a body Postgres has written.
		scheduleCanonSaveJob({
			universeId,
			entityId: entry.id,
			entityName: entry.name,
			userId,
			oldBody: entry.body,
			newBody: body,
			// The worker cannot negotiate a locale from a request that has ended.
			locale,
			triggerRevisionId: saved.revisionId
		});
		// LOR-2014: an entry near where the party is has its brief redone, once a burst of saves
		// has gone quiet.
		void requestPreparation(conn, {
			universeId,
			reason: 'save',
			entityId: entry.id,
			locale,
			delayMs: 60_000
		});
	}

	return { revisionId: saved.revisionId, at: saved.savedAt.getTime(), nothingToRead };
}
