/**
 * The Loremaster's state (decision RD5): which gesture he makes, and the sentence that says
 * the same thing beside it. Every signal is something the product
 * really has; nothing here reads a clock, so time comes in as an argument.
 */
import type { FaceState } from '@canonry/tokens/loremaster-face';
import type { Messages } from '#lib/i18n/messages.ts';

/** How long a face stays before another may replace it, so a fast stream never flickers. */
export const MIN_HOLD_MS = 600;

/** How long "accepted" shows after an accept. */
export const ACCEPT_MS = 3200;

export interface LoremasterSignals {
	/** Generation is switched off in this world. */
	aiOff?: boolean;
	/** At the table, while the Loremaster drafts for it. */
	table?: boolean;
	/** What a call in flight is doing: looking for sources, a model at work before its first
	 * word, reading or writing. */
	work?: 'searching' | 'thinking' | 'reading' | 'drafting' | null;
	/** An accept landed within the last `ACCEPT_MS`. */
	accepted?: boolean;
	/** The GM is writing a question. */
	listening?: boolean;
	/** The latest model call failed. */
	failed?: boolean;
	/** A save's background plan is still running. */
	savePlan?: boolean;
	/** Proposals waiting for a decision. */
	pending?: number;
}

export function faceStateOf(signals: LoremasterSignals): FaceState {
	if (signals.aiOff) return 'asleep';
	if (signals.table) return 'table';
	if (signals.work) return signals.work;
	// What just happened outranks what was already there: an accept, then the GM typing,
	// both come after a failure that is still on screen.
	if (signals.accepted) return 'done';
	if (signals.listening) return 'listening';
	if (signals.failed) return 'sorry';
	if (signals.savePlan) return 'reading';
	if (signals.pending) return 'waiting';
	return 'idle';
}

export interface Presence {
	face: FaceState;
	sentence: string;
}

export function presenceOf(signals: LoremasterSignals, t: Messages['loremaster']): Presence {
	const face = faceStateOf(signals);
	let sentence: string;
	if (face === 'waiting') sentence = t.waiting(signals.pending ?? 0);
	// "Reading" is either an answer's sources or a save's plan, and says which.
	else if (face === 'reading') sentence = signals.work ? t.reading : t.readingSave;
	else sentence = t[face];
	return { face, sentence };
}

/** The phases of the latest Ask turn: searching until its sources arrive, thinking until its
 * first word, then drafting, and failed once it settled with an error. A draft the turn lost
 * is not a failed request: the turn says which one itself. */
export function askSignals(
	turn:
		{ asking: boolean; sourcesSeen: boolean; answer: string; failure: object | null } | undefined
): Pick<LoremasterSignals, 'work' | 'failed'> {
	if (!turn) return {};
	if (turn.asking) {
		if (turn.answer.length > 0) return { work: 'drafting' };
		return { work: turn.sourcesSeen ? 'thinking' : 'searching' };
	}
	return { failed: turn.failure !== null };
}

export interface Held<T> {
	value: T;
	/** When `value.face` started showing, in the caller's milliseconds. */
	since: number;
}

/**
 * The minimum hold: the face to show now, given the one showing and the one wanted. A new
 * sentence for the same face applies at once; a new face waits until the showing one has had
 * `MIN_HOLD_MS`, and `retryIn` says when to ask again.
 */
export function holdFace<T extends { face: FaceState }>(
	held: Held<T>,
	next: T,
	now: number
): { held: Held<T>; retryIn: number | null } {
	if (next.face === held.value.face) {
		return { held: { value: next, since: held.since }, retryIn: null };
	}
	const remaining = held.since + MIN_HOLD_MS - now;
	if (remaining > 0) return { held, retryIn: remaining };
	return { held: { value: next, since: now }, retryIn: null };
}
