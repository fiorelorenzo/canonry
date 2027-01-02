/**
 * LOR-2283, guardrail 6: what a screen the players can see may draw. Everything drawn while
 * covered comes from these two projections, so no surface can print what is not in them. The
 * world keeps only what players were given, under the names they have for it. The evening keeps
 * what was done, without the GM's words about it.
 */
import { fold } from '#lib/command/match.ts';
import type { Action, Evening } from './evening.ts';
import type { DeskEntry, DeskWorld, WorldIndex } from './world.ts';

function coveredEntry(entry: DeskEntry): DeskEntry {
	const known = !entry.onlyYou && entry.players !== 'none';
	return {
		...entry,
		slug: known ? entry.slug : entry.id,
		name: known ? (entry.playersName ?? '') : '',
		aliases: [],
		body: known ? (entry.playersText ?? '') : '',
		coverId: known ? entry.coverId : null,
		onlyYou: false,
		players: known ? entry.players : 'none',
		playersName: known ? entry.playersName : null,
		playersText: known ? entry.playersText : null
	};
}

/** The world as players have it. No ties: a link players were not given says a secret by itself. */
export function coveredWorld(world: DeskWorld): DeskWorld {
	const entries = world.entries.map(coveredEntry);
	const known = new Set(entries.filter((one) => one.players !== 'none').map((one) => one.id));
	return {
		entries,
		ties: [],
		rules: world.rules,
		sounds: world.sounds.filter((one) => known.has(one.placeId))
	};
}

/** Names players were not given, and the words of them. Until the whole world is here
 * (`partial`), every name that is not known to be told or made up tonight is held back. */
function untold(full: WorldIndex, made: string[], partial: boolean): (name: string) => boolean {
	const told = new Set<string>();
	const held: string[] = [];
	for (const entry of full.entries) {
		if (entry.players !== 'none' && entry.playersName) told.add(fold(entry.playersName));
		else held.push(...entry.labels);
	}
	for (const name of made) told.add(fold(name));
	return (name) => {
		const typed = fold(name);
		if (told.has(typed)) return false;
		if (partial) return true;
		return held.some((label) => label === typed || ` ${label} `.includes(` ${typed} `));
	};
}

function coveredAction(action: Action, hidden: (name: string) => boolean): Action {
	switch (action.kind) {
		case 'note':
			return { ...action, text: '', aboutId: null };
		case 'mark':
			return { ...action, label: '' };
		case 'made':
			return { ...action, role: '' };
		case 'roll':
			// A table's row follows its title after a colon.
			return { ...action, label: action.label.split(':')[0] };
		case 'stopped':
			return { ...action, text: '' };
		case 'turns':
			return {
				...action,
				order: action.order.map((one) => ({ ...one, name: hidden(one.name) ? '' : one.name }))
			};
		default:
			return action;
	}
}

export function coveredEvening(evening: Evening, full: WorldIndex, partial = false): Evening {
	const hidden = untold(
		full,
		evening.made.map((one) => one.name),
		partial
	);
	return {
		...evening,
		made: evening.made.map((one) => ({ ...one, role: '' })),
		notes: evening.notes.map((one) => ({ ...one, text: '', aboutId: null })),
		marks: evening.marks.map((one) => ({ ...one, label: '' })),
		reveals: evening.reveals,
		turns: evening.turns && {
			at: evening.turns.at,
			order: evening.turns.order.map((one) => ({
				...one,
				name: hidden(one.name) ? '' : one.name
			}))
		},
		stopped: '',
		done: evening.done.map((action) => coveredAction(action, hidden))
	};
}
