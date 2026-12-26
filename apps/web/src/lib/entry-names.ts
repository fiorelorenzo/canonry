/**
 * Every name the world's entries go by, which writing needs and reading does not: the entry page
 * carries only the names its own text uses, and fetches the rest once it is open (LOR-1994). The
 * answer is revalidated against its `ETag`, so an unchanged world is not sent twice.
 */
import type { MentionTarget } from '@canonry/lang';

/** `[name, slug, aliases, shown]`, as `/w/<universe>/names` sends it: `shown` is 0 for an entry
 * the players' view never links, 1 for one linked by its name, 2 by its aliases too. */
export type EntryNameRow = [string, string, MentionTarget['aliases'], 0 | 1 | 2];

export interface EntryNames {
	/** What the GM's writing resolves against. */
	all: MentionTarget[];
	/** What the preview of the players' side resolves against. */
	players: MentionTarget[];
}

/** A list read for an earlier state of the page, with what the page has now over it: the page is
 * newer until the list is read again, and stays so when that fails. */
export function withPageNames(
	read: MentionTarget[] | undefined,
	page: MentionTarget[]
): MentionTarget[] {
	if (!read) return page;
	const newer = new Map(page.map((target) => [target.slug, target]));
	const merged = read.map((target) => {
		const now = newer.get(target.slug);
		if (now) newer.delete(target.slug);
		return now ?? target;
	});
	return newer.size ? [...merged, ...newer.values()] : merged;
}

/** Null when the list could not be read, offline say: the page keeps what it has. */
export async function fetchEntryNames(universeSlug: string): Promise<EntryNames | null> {
	try {
		const response = await fetch(`/w/${universeSlug}/names`);
		if (!response.ok) return null;
		const rows = (await response.json()) as EntryNameRow[];
		return {
			all: rows.map(([name, slug, aliases]) => ({ name, slug, aliases })),
			players: rows
				.filter((row) => row[3] > 0)
				.map(([name, slug, aliases, shown]) => ({
					name,
					slug,
					aliases: shown === 2 ? aliases : []
				}))
		};
	} catch {
		return null;
	}
}
