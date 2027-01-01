/**
 * The world's names, for the answers that link them: read when a conversation is drawn and again
 * when it may have changed, and kept per world. A failed read keeps what was there: an answer
 * without links is still the answer.
 */
import type { entryLinks } from '@canonry/db';
import { buildNameIndex, type NameIndex } from '#lib/components/entry/live-links.ts';

export type EntryLink = Awaited<ReturnType<typeof entryLinks>>[number];

export interface WorldNames {
	index: NameIndex;
	bySlug: Map<string, EntryLink>;
}

const NONE: WorldNames = { index: buildNameIndex([]), bySlug: new Map() };

let worlds = $state.raw<Record<string, WorldNames>>({});

export function worldNames(universeSlug: string): WorldNames {
	return worlds[universeSlug] ?? NONE;
}

export function namesOf(links: EntryLink[]): WorldNames {
	// Never written to once built: a new read makes a new one.
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	return { index: buildNameIndex(links), bySlug: new Map(links.map((link) => [link.slug, link])) };
}

export async function loadWorldNames(universeSlug: string): Promise<void> {
	const response = await fetch(`/w/${universeSlug}/ask/names`).catch(() => null);
	if (!response?.ok) return;
	const links = (await response.json().catch(() => null)) as EntryLink[] | null;
	if (links) worlds = { ...worlds, [universeSlug]: namesOf(links) };
}
