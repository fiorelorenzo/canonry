/**
 * Every name the world's entries go by, which writing needs and reading does not: the entry page
 * carries only the names its own text uses, and fetches the rest once it is open (LOR-1994). The
 * answer is revalidated against its `ETag`, so an unchanged world is not sent twice.
 */
import type { MentionTarget } from '@canonry/lang';
import type { MapKind } from '@canonry/map';
import type { KindedTarget } from '#lib/markdown.ts';

/** `[name, slug, aliases, kind]`, as `/w/<universe>/names` sends it. */
export type EntryNameRow = [string, string, MentionTarget['aliases'], MapKind?];

/** A list read for an earlier state of the page, with what the page has now over it: the page is
 * newer until the list is read again, and stays so when that fails. */
export function withPageNames<T extends MentionTarget>(read: T[] | undefined, page: T[]): T[] {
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
export async function fetchEntryNames(universeSlug: string): Promise<KindedTarget[] | null> {
	try {
		const response = await fetch(`/w/${universeSlug}/names`);
		if (!response.ok) return null;
		const rows = (await response.json()) as EntryNameRow[];
		return rows.map(([name, slug, aliases, kind]) => ({ name, slug, aliases, kind }));
	} catch {
		return null;
	}
}
