/**
 * LOR-1319: whatever is cut, everything outside the listed sentences stays as it was written and
 * fences stay fences. Held over generated entries: paragraphs, lists, quotes, tables, headings
 * and secret blocks, with mentions in any of them.
 */
import { describe, expect, it } from 'vitest';
import { mentionSentences, removeMentionSentences } from './mention-removal.js';
import { splitSecretBlocks } from './secret-blocks.js';
import { sentenceKey } from './sentences.js';

const vey = (name: string): boolean => name === 'Vey';

/** A small seeded generator, so a failure names the case that reproduces it. */
function random(seed: number): () => number {
	let state = seed;
	return () => {
		state = (state + 0x6d2b79f5) | 0;
		let t = Math.imul(state ^ (state >>> 15), 1 | state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

interface Sentence {
	id: number;
	/** As written, a quote's line break and marker included. */
	raw: string;
	mentions: boolean;
	/** Paragraphs that a blank line or a fence keeps apart have different numbers. */
	paragraph: number;
	/** The marker it was written right after, when it opened its line. */
	marker: string;
}

function generate(seed: number): { body: string; sentences: Sentence[] } {
	const next = random(seed);
	const upTo = (n: number): number => Math.floor(next() * n);
	const pick = <T>(items: T[]): T => items[upTo(items.length)]!;
	const sentences: Sentence[] = [];
	let paragraph = 0;
	const sentence = (marker: string, wrap = ' '): string => {
		const id = sentences.length;
		const mentions = next() < 0.45;
		const raw = `S${id} ${mentions ? 'at [[Vey]]' : 'calm'}${wrap}ends.`;
		sentences.push({ id, raw, mentions, paragraph, marker });
		return raw;
	};
	const run = (first: string, joins: string[], wrap: () => string = () => ' '): string => {
		let text = first + sentence(first, wrap());
		for (let i = upTo(4); i > 0; i--) text += pick(joins) + sentence('', wrap());
		return text;
	};

	const block = (): string => {
		paragraph += 1;
		switch (upTo(5)) {
			case 0:
				return run('', [' ', '  ', '\n']);
			case 1:
				return run(pick(['- ', '1. ', '* [ ] ']), [' ']);
			case 2:
				return run('> ', [' ', '\n> '], () => pick([' ', '\n> ']));
			case 3:
				return `## ${sentence('## ')}`;
			default: {
				const cell = (): string => (next() < 0.8 ? sentence('') : '');
				const rows = [`| ${cell()} | ${cell()} |`, '| --- | --- |'];
				for (let i = upTo(3); i > 0; i--) rows.push(`| ${cell()} | ${cell()} |`);
				return rows.join('\n');
			}
		}
	};

	const parts: string[] = [];
	for (let i = 1 + upTo(5); i > 0; i--) {
		if (next() < 0.25) {
			const inside = [block()];
			if (next() < 0.5) inside.push(block());
			parts.push(`${pick([':::secret', ':::gmnote'])}\n${inside.join('\n\n')}\n:::`);
		} else {
			parts.push(block());
		}
	}
	return { body: parts.join('\n\n'), sentences };
}

const fenceLines = (body: string): string[] =>
	body.split('\n').filter((line) => line.startsWith(':::'));

/** Which side of the fences each sentence is on. */
function sides(body: string): Map<number, string> {
	const found = new Map<number, string>();
	for (const segment of splitSecretBlocks(body)) {
		for (const match of segment.text.matchAll(/S(\d+) /g))
			found.set(Number(match[1]), segment.kind);
	}
	return found;
}

function onlyDeletes(before: string, after: string): boolean {
	let at = 0;
	for (const character of after) {
		at = before.indexOf(character, at) + 1;
		if (at === 0) return false;
	}
	return true;
}

describe('removing the sentences that mention a deleted entry, on generated entries', () => {
	it('takes the listed sentences and nothing else', () => {
		for (let seed = 1; seed <= 4000; seed++) {
			const { body, sentences } = generate(seed);
			const listed = new Set(mentionSentences(body, vey));
			expect(listed.size, `seed ${seed}`).toBe(sentences.filter((s) => s.mentions).length);
			const out = removeMentionSentences(body, vey, listed);
			const why = `seed ${seed}\n${JSON.stringify(body)}\n${JSON.stringify(out)}`;

			const kept = sentences.filter((s) => !s.mentions);
			expect(
				[...out.matchAll(/S(\d+) /g)].map((m) => Number(m[1])),
				why
			).toEqual(kept.map((s) => s.id));
			expect(out.includes('[[Vey]]'), why).toBe(false);
			expect(onlyDeletes(body, out), why).toBe(true);
			expect(fenceLines(out), why).toEqual(fenceLines(body));
			const was = sides(body);
			const is = sides(out);
			for (const s of kept) expect(is.get(s.id), why).toBe(was.get(s.id));

			let previous: Sentence | undefined;
			for (const s of kept) {
				const at = out.indexOf(s.raw);
				expect(at, why).toBeGreaterThanOrEqual(0);
				if (s.marker) expect(out.slice(0, at).endsWith(s.marker), why).toBe(true);
				// Two paragraphs never run into one.
				if (previous && previous.paragraph !== s.paragraph) {
					const between = out.slice(out.indexOf(previous.raw) + previous.raw.length, at);
					expect(between.includes('\n\n'), why).toBe(true);
				}
				previous = s;
			}

			for (const line of body.split('\n')) {
				if (!line.startsWith('|')) continue;
				if (!line.includes('[[Vey]]')) expect(out.split('\n'), why).toContain(line);
			}
			expect(
				out
					.split('\n')
					.filter((line) => line.startsWith('|'))
					.map((l) => l.split('|').length),
				why
			).toEqual(
				body
					.split('\n')
					.filter((line) => line.startsWith('|'))
					.map((l) => l.split('|').length)
			);
		}
	});

	it('takes only what was listed, however many sentences mention the entry', () => {
		for (let seed = 1; seed <= 1000; seed++) {
			const { body, sentences } = generate(seed);
			const all = mentionSentences(body, vey);
			const listed = new Set(all.filter((_, i) => i % 2 === 0));
			const out = removeMentionSentences(body, vey, listed);
			const gone = sentences.filter((s) => listed.has(sentenceKey(s.raw.replaceAll('\n> ', ' '))));
			const kept = sentences.filter((s) => !gone.includes(s));
			expect(
				[...out.matchAll(/S(\d+) /g)].map((m) => Number(m[1])),
				`seed ${seed}\n${JSON.stringify(body)}\n${JSON.stringify(out)}`
			).toEqual(kept.map((s) => s.id));
		}
	});
});
