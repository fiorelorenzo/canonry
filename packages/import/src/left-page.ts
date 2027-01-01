/**
 * A page an import left out, as the GM saves it in one press from the import's page: the file as
 * it is for a page of rules, and for an entry with what it hides from players kept hidden.
 */
import { gmNote, isWhollyHidden, passagesText, splitHidden } from './hidden.js';
import { rulesDraft } from './rules-draft.js';
import { sourceKey, type SourceReader } from './sources.js';

export async function leftPage(sources: SourceReader, path: string) {
	await sources.prepare?.();
	const { content } = await sources.read(path);
	const draft = await rulesDraft(sources, path, content);
	if (!draft) return null;
	const { title, body } = draft;
	const { open, hidden } = splitHidden(path, body);
	const key = sourceKey(sources, path);
	return {
		title,
		body,
		entryBody: isWhollyHidden(content)
			? gmNote(body)
			: hidden.length > 0
				? [open.trim(), gmNote(passagesText(hidden))].filter(Boolean).join('\n\n')
				: body,
		/** What a later import knows the file by. */
		externalIds: key === path ? [key] : [key, path]
	};
}
