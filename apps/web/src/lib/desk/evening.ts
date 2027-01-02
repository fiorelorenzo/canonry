/**
 * An evening as the list of what the GM did in it (LOR-2283). The page applies each thing as it
 * is pressed and keeps it until the server has it; the server files them once each. Both read
 * the state from the same reduction, so a screen that reloads or was offline shows the same.
 */

export interface Turn {
	name: string;
	score: number | null;
}

export type Deed =
	/** `anyway`: sent again by a press after the server said something newer is there. */
	| {
			kind: 'start';
			/** `null` for a session this press creates, under the `number` the screen offered. */
			sessionId: string | null;
			number?: number;
			placeId: string | null;
			present: string[];
			anyway?: boolean;
	  }
	| { kind: 'place'; placeId: string | null; present: string[]; anyway?: boolean }
	| { kind: 'here'; entityId: string; present: boolean }
	| { kind: 'note'; text: string; aboutId: string | null }
	| { kind: 'mark'; label: string }
	/** Written by the server when it reveals, never sent by the page. */
	| {
			kind: 'reveal';
			entityId: string;
			name: string;
			sentence: string | null;
			token: string;
			/** LOR-2289: a secret sentence, which taking back hides again. */
			secret?: boolean;
	  }
	| { kind: 'hide'; entityId: string }
	| { kind: 'made'; name: string; role: string }
	| { kind: 'gone'; name: string }
	| { kind: 'name'; name: string }
	| { kind: 'turns'; order: Turn[] }
	| { kind: 'next' }
	| { kind: 'turnsEnd' }
	/** `sides` of dice thrown, `advantage` when two hands were, and `table` when `label` is a
	 * table's title and the row drawn (LOR-2288). */
	| {
			kind: 'roll';
			label: string;
			total: number;
			rolls: number[];
			sides?: number;
			advantage?: 'advantage' | 'disadvantage';
			table?: boolean;
	  }
	| { kind: 'time'; words: string }
	| { kind: 'sound'; placeId: string | null }
	/** The GM is closing: the close screen, until the evening ends or they go back to play. */
	| { kind: 'close' }
	| { kind: 'reopen' }
	| { kind: 'stopped'; text: string }
	| { kind: 'nextDate'; date: string }
	| { kind: 'keepNote'; of: string; keep: boolean }
	| { kind: 'keepMade'; of: string; choice: 'keep' | 'same' | 'no' }
	| { kind: 'end' }
	| { kind: 'undo'; of: string };

export type DeedKind = Deed['kind'];

export type Action = Deed & {
	/** The device's own, so a thing sent twice is done once. */
	id: string;
	/** The evening it belongs to. */
	evening: string;
	at: string;
};

export interface Made {
	id: string;
	name: string;
	role: string;
	here: boolean;
	choice: 'keep' | 'same' | 'no' | null;
	at: string;
}

export interface Evening {
	sessionId: string | null;
	placeId: string | null;
	previousPlaceId: string | null;
	present: string[];
	/** Places and people of tonight, in the order they came. */
	visited: string[];
	appeared: string[];
	made: Made[];
	notes: { id: string; text: string; aboutId: string | null; keep: boolean; at: string }[];
	marks: { id: string; label: string; at: string }[];
	reveals: {
		id: string;
		entityId: string;
		name: string;
		sentence: string | null;
		token: string;
		at: string;
	}[];
	turns: { order: Turn[]; at: number } | null;
	time: string;
	soundPlaceId: string | null;
	closing: boolean;
	ended: boolean;
	stopped: string;
	nextDate: string;
	/** What was done, newest last, without what was undone. */
	done: Action[];
}

/** The kinds "undo" takes back. Ending, and hiding from players, are not undone: a hide is
 * undone by revealing, which is confirmed. */
export const UNDOABLE: ReadonlySet<DeedKind> = new Set<DeedKind>([
	'place',
	'here',
	'note',
	'mark',
	'reveal',
	'made',
	'gone',
	'name',
	'turns',
	'next',
	'turnsEnd',
	'roll',
	'time',
	'sound'
]);

export function sortTurns(order: readonly Turn[]): Turn[] {
	return [...order].sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
}

const key = (name: string) => name.toLocaleLowerCase();

/** "Iselde" and "Iselde Wrenn" are one fighter, where only one of the order fits. */
function sameAs(order: ReadonlyMap<string, Turn>, name: string): string {
	const typed = key(name);
	if (order.has(typed)) return typed;
	const fits = [...order.keys()].filter(
		(one) => one.startsWith(`${typed} `) || typed.startsWith(`${one} `)
	);
	return fits.length === 1 ? fits[0] : typed;
}

/** New scores on top of the order there is, keeping whose turn it is. */
function merged(turns: Evening['turns'], given: readonly Turn[]): Evening['turns'] {
	const acting = turns ? turns.order[turns.at]?.name : undefined;
	const order = new Map((turns?.order ?? []).map((one) => [key(one.name), one]));
	for (const one of given) {
		const same = sameAs(order, one.name);
		const kept = order.get(same);
		if (one.score === null && kept) continue;
		// The fuller name stays.
		order.set(same, kept && kept.name.length > one.name.length ? { ...one, name: kept.name } : one);
	}
	const sorted = sortTurns([...order.values()]);
	const at = acting ? sorted.findIndex((one) => one.name === acting) : 0;
	return { order: sorted, at: Math.max(0, at) };
}

export function reduce(actions: readonly Action[]): Evening {
	const undone = new Set<string>();
	for (const action of actions) if (action.kind === 'undo') undone.add(action.of);

	const evening: Evening = {
		sessionId: null,
		placeId: null,
		previousPlaceId: null,
		present: [],
		visited: [],
		appeared: [],
		made: [],
		notes: [],
		marks: [],
		reveals: [],
		turns: null,
		time: '',
		soundPlaceId: null,
		closing: false,
		ended: false,
		stopped: '',
		nextDate: '',
		done: []
	};
	const seen = (list: string[], id: string) => {
		if (!list.includes(id)) list.push(id);
	};
	const arrive = (placeId: string | null, present: string[]) => {
		if (evening.placeId !== placeId) evening.previousPlaceId = evening.placeId;
		evening.placeId = placeId;
		evening.present = [...present];
		if (placeId) seen(evening.visited, placeId);
		for (const id of present) seen(evening.appeared, id);
		for (const one of evening.made) one.here = false;
	};

	for (const action of actions) {
		if (action.kind === 'undo' || undone.has(action.id)) continue;
		evening.done.push(action);
		switch (action.kind) {
			case 'start':
				evening.sessionId = action.sessionId;
				evening.ended = false;
				arrive(action.placeId, action.present);
				break;
			case 'place':
				arrive(action.placeId, action.present);
				break;
			case 'here':
				evening.present = evening.present.filter((id) => id !== action.entityId);
				if (action.present) {
					evening.present.push(action.entityId);
					seen(evening.appeared, action.entityId);
				}
				break;
			case 'made':
				evening.made.push({
					id: action.id,
					name: action.name,
					role: action.role,
					here: true,
					choice: null,
					at: action.at
				});
				break;
			case 'gone':
				for (const one of evening.made) if (key(one.name) === key(action.name)) one.here = false;
				break;
			case 'note':
				evening.notes.push({
					id: action.id,
					text: action.text,
					aboutId: action.aboutId,
					keep: true,
					at: action.at
				});
				break;
			case 'keepNote': {
				const note = evening.notes.find((one) => one.id === action.of);
				if (note) note.keep = action.keep;
				break;
			}
			case 'keepMade': {
				const one = evening.made.find((made) => made.id === action.of);
				if (one) one.choice = action.choice;
				break;
			}
			case 'mark':
				evening.marks.push({ id: action.id, label: action.label, at: action.at });
				break;
			case 'reveal':
				evening.reveals.push({
					id: action.id,
					entityId: action.entityId,
					name: action.name,
					sentence: action.sentence,
					token: action.token,
					at: action.at
				});
				break;
			case 'hide':
				evening.reveals = evening.reveals.filter((one) => one.entityId !== action.entityId);
				break;
			case 'turns':
				evening.turns = merged(evening.turns, action.order);
				break;
			case 'next':
				if (evening.turns?.order.length) {
					evening.turns = {
						order: evening.turns.order,
						at: (evening.turns.at + 1) % evening.turns.order.length
					};
				}
				break;
			case 'turnsEnd':
				evening.turns = null;
				break;
			case 'time':
				evening.time = action.words;
				break;
			case 'sound':
				evening.soundPlaceId = action.placeId;
				break;
			case 'close':
				evening.closing = true;
				break;
			case 'reopen':
				evening.closing = false;
				break;
			case 'stopped':
				evening.stopped = action.text;
				break;
			case 'nextDate':
				evening.nextDate = action.date;
				break;
			case 'end':
				evening.ended = true;
				evening.closing = false;
				break;
		}
	}
	return evening;
}

/** What the screen shows as done. Hiding from players, and undoing a reveal, change what they
 * have only once the server says so: while they wait, nothing looks taken back. */
export function onScreen(filed: readonly Action[], waiting: readonly Action[]): Action[] {
	const known = new Set(filed.map((action) => action.id));
	const all = [...filed, ...waiting.filter((action) => !known.has(action.id))];
	const reveals = new Set(all.flatMap((one) => (one.kind === 'reveal' ? [one.id] : [])));
	return all.filter(
		(action) =>
			known.has(action.id) ||
			!(action.kind === 'hide' || (action.kind === 'undo' && reveals.has(action.of)))
	);
}

/** What "undo" would take back: the last thing done that can be. */
export function lastUndoable(evening: Evening): Action | null {
	return evening.done.findLast((action) => UNDOABLE.has(action.kind)) ?? null;
}
