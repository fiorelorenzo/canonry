/**
 * From the words of each piece to the lines of the recording: times mapped back, the pieces of one
 * microphone stitched so that a voice keeps its label across them, the tracks merged by time.
 */
import type { TranscribedWord } from '@canonry/ai';
import type { TranscriptLine } from '@canonry/db/schema';
import { timeInRecording, type Piece } from './audio.js';

/** A word at its time in the recording, and who said it. */
export interface Spoken {
	text: string;
	start: number;
	end: number;
	voice: string;
}

export function inRecording(words: readonly TranscribedWord[], piece: Piece): TranscribedWord[] {
	return words.map((word) => ({
		...word,
		start: timeInRecording(piece, word.start),
		end: timeInRecording(piece, word.end)
	}));
}

const plain = (text: string) => text.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** The words of one microphone, piece by piece: the transcriber labels voices anew in each. */
export class Voices {
	readonly words: Spoken[] = [];
	private count = 0;

	add(next: readonly TranscribedWord[], overlap: { from: number; to: number } | null): void {
		const labels = this.match(next, overlap);
		const cut = overlap ? (overlap.from + overlap.to) / 2 : -Infinity;
		while (this.words.length > 0 && this.words.at(-1)!.start >= cut && overlap) this.words.pop();
		for (const word of next) {
			if (word.start < cut) continue;
			const raw = word.speaker ?? '';
			let voice = labels.get(raw);
			if (voice === undefined) labels.set(raw, (voice = String(++this.count)));
			this.words.push({ text: word.text, start: word.start, end: word.end, voice });
		}
	}

	/** Which voice each label of `next` already is: the one that said the same words at the same
	 * time in the stretch both pieces hold. */
	private match(
		next: readonly TranscribedWord[],
		overlap: { from: number; to: number } | null
	): Map<string, string> {
		const labels = new Map<string, string>();
		if (!overlap) return labels;
		const before = this.words.filter((word) => word.start >= overlap.from - 2);
		const votes = new Map<string, number>();
		for (const word of next) {
			if (word.start > overlap.to + 2) break;
			const same = before.find(
				(one) => Math.abs(one.start - word.start) < 1.5 && plain(one.text) === plain(word.text)
			);
			if (!same) continue;
			const key = `${word.speaker ?? ''}\n${same.voice}`;
			votes.set(key, (votes.get(key) ?? 0) + 1);
		}
		const taken = new Set<string>();
		for (const [key] of [...votes].sort((a, b) => b[1] - a[1])) {
			const [raw, voice] = key.split('\n') as [string, string];
			if (labels.has(raw) || taken.has(voice)) continue;
			labels.set(raw, voice);
			taken.add(voice);
		}
		return labels;
	}
}

const LINE_GAP = 1.5;
const LONG_LINE = 25;

/** Words grouped into lines: a new one where the voice changes, after a silence, or at the end of
 * a sentence once the line is long. */
export function linesOf(words: readonly Spoken[]): TranscriptLine[] {
	const lines: TranscriptLine[] = [];
	let last: Spoken | undefined;
	for (const word of words) {
		const line = lines.at(-1);
		const breaks =
			!line ||
			!last ||
			last.voice !== word.voice ||
			word.start - last.end > LINE_GAP ||
			(word.start * 1000 - line.startMs > LONG_LINE * 1000 && /[.?!…]$/.test(last.text));
		if (breaks) {
			lines.push({
				startMs: Math.round(word.start * 1000),
				endMs: Math.round(word.end * 1000),
				voice: word.voice,
				text: word.text
			});
		} else {
			line.text += ` ${word.text}`;
			line.endMs = Math.round(word.end * 1000);
		}
		last = word;
	}
	return lines;
}
