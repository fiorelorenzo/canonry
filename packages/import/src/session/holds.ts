/**
 * LOR-1263: when a recording's words may not be used. A no, a request to delete the evening, a
 * request to remove somebody's words whose voice nobody knows yet, or a yes given when the sound
 * or the words went somewhere else holds the work until it is settled.
 */
import type { recordingConsent, TranscriptLine } from '@canonry/db/schema';

export type ConsentRow = typeof recordingConsent.$inferSelect;

/** One voice of a recording: its label in the transcript and what it is called. */
export interface Voice {
	key: string;
	name: string;
}

export type WorkHold = 'refused' | 'delete' | 'which' | 'changed';

/** Whether a yes that still stands was given to other recipients than `recipients`. */
export function askAgain(row: ConsentRow, recipients: string): boolean {
	return row.agreed && !row.withdrawnAt && row.recipients !== recipients;
}

/** Whether a voice called `voice` is `name`'s: the whole name, or "Marco (Thorn)". */
export function saidBy(voice: string, name: string): boolean {
	const called = voice.toLocaleLowerCase();
	const own = name.toLocaleLowerCase();
	return called === own || called.startsWith(`${own} (`);
}

export function transcriptVoices(
	lines: readonly TranscriptLine[],
	names: Record<string, string>
): Voice[] {
	return [...new Set(lines.map((line) => line.voice))].map((key) => ({
		key,
		name: names[key] ?? key
	}));
}

const removals = (consents: readonly ConsentRow[]) =>
	consents.filter((row) => row.withdrawnAt && row.withdrawRequest === 'remove_lines');

/** The requests to remove somebody's words whose voice nobody knows yet. */
export function unmatched(consents: readonly ConsentRow[], voices: readonly Voice[]): ConsentRow[] {
	return removals(consents).filter(
		(row) => row.removedVoices === null && !voices.some((voice) => saidBy(voice.name, row.name))
	);
}

/** Why nothing may be written out or read now, or null. A GM who has settled a request with an
 * unknown voice lets the sound be written out, to hear which voice it is. */
export function workHold(
	consents: readonly ConsentRow[],
	voices: readonly Voice[],
	recipients: string
): WorkHold | null {
	if (consents.some((row) => !row.agreed)) return 'refused';
	if (consents.some((row) => row.withdrawnAt && row.withdrawRequest === 'delete_all')) {
		return 'delete';
	}
	if (unmatched(consents, voices).some((row) => !row.settledAt)) return 'which';
	return consents.some((row) => askAgain(row, recipients)) ? 'changed' : null;
}

/** Whether somebody asked for the words of this voice to go. */
export function isRemoved(consents: readonly ConsentRow[], voice: Voice): boolean {
	return removals(consents).some(
		(row) => row.removedVoices?.includes(voice.key) || saidBy(voice.name, row.name)
	);
}

/** The requests a name settles by itself, with the voices it matched: kept, since those voices'
 * lines are then gone and could not be matched again. */
export function matched(
	consents: readonly ConsentRow[],
	voices: readonly Voice[]
): { id: string; voices: string[] }[] {
	return removals(consents).flatMap((row) => {
		if (row.removedVoices !== null) return [];
		const found = voices.filter((voice) => saidBy(voice.name, row.name)).map((voice) => voice.key);
		return found.length > 0 ? [{ id: row.id, voices: found }] : [];
	});
}
