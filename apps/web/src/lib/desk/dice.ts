/** Dice, and the tables and name lists a world's rules pages hold (LOR-2283). No model. */
import { fold } from '#lib/command/match.ts';
import type { DeskRulesPage } from './world.ts';

export type Advantage = 'none' | 'advantage' | 'disadvantage';

export interface Dice {
	count: number;
	sides: number;
	plus: number;
}

export function parseDice(expression: string): Dice | null {
	const found = /^(\d{0,2})d(\d{1,4})([+-]\d{1,3})?$/i.exec(expression.replace(/\s+/g, ''));
	if (!found) return null;
	const count = Number(found[1] || 1);
	const sides = Number(found[2]);
	if (count < 1 || count > 50 || sides < 2 || sides > 1000) return null;
	return { count, sides, plus: Number(found[3] ?? 0) };
}

export const diceText = ({ count, sides, plus }: Dice): string =>
	`${count > 1 ? count : ''}d${sides}${plus ? (plus > 0 ? `+${plus}` : plus) : ''}`;

export interface Rolled {
	total: number;
	rolls: number[];
}

/** With advantage or disadvantage the whole hand is rolled twice and one kept. */
export function roll(dice: Dice, advantage: Advantage, random: () => number = Math.random): Rolled {
	const hand = () =>
		Array.from({ length: dice.count }, () => 1 + Math.floor(random() * dice.sides));
	const sum = (rolls: number[]) => rolls.reduce((total, one) => total + one, 0);
	const first = hand();
	if (advantage === 'none') return { total: sum(first) + dice.plus, rolls: first };
	const second = hand();
	const keepFirst =
		advantage === 'advantage' ? sum(first) >= sum(second) : sum(first) <= sum(second);
	const kept = keepFirst ? first : second;
	return { total: sum(kept) + dice.plus, rolls: [...first, ...second] };
}

export interface RandomTable {
	pageId: string;
	/** The heading over it, or the page's title. */
	title: string;
	/** `from`..`to` are the faces of the die that give the row. */
	rows: { from: number; to: number; text: string }[];
}

const DIVIDER = /^\|?[\s:|-]+\|?$/;
const RANGE = /^(\d{1,4})(?:\s*[-–]\s*(\d{1,4}))?$/;

/** Every table and list of a page, each under its heading. */
export function tablesOf(page: DeskRulesPage): RandomTable[] {
	const tables: RandomTable[] = [];
	let title = page.title;
	let items: string[][] = [];
	const close = () => {
		if (items.length > 1) {
			const ranged = items.every((cells) => cells.length > 1 && RANGE.test(cells[0]));
			const rows = items.map((cells, at) => {
				if (ranged) {
					const [, from, to] = RANGE.exec(cells[0])!;
					return { from: Number(from), to: Number(to ?? from), text: cells.slice(1).join(': ') };
				}
				return { from: at + 1, to: at + 1, text: cells.join(': ') };
			});
			tables.push({ pageId: page.id, title, rows });
		}
		items = [];
	};
	const lines = page.body.split('\n');
	let inTable = false;
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i].trim();
		const heading = /^#{1,6}\s+(.*)$/.exec(line);
		if (heading) {
			close();
			title = heading[1].trim();
			inTable = false;
		} else if (line.startsWith('|')) {
			if (DIVIDER.test(line)) continue;
			// The row above the divider is the header.
			if (!inTable && DIVIDER.test(lines[i + 1]?.trim() ?? '')) {
				close();
				inTable = true;
				continue;
			}
			inTable = true;
			items.push(
				line
					.replace(/^\||\|$/g, '')
					.split('|')
					.map((cell) => cell.trim())
			);
		} else if (/^(?:[-*+]|\d+[.)])\s+/.test(line)) {
			inTable = false;
			items.push([line.replace(/^(?:[-*+]|\d+[.)])\s+/, '')]);
		} else {
			inTable = false;
			if (line) close();
		}
	}
	close();
	return tables;
}

export const allTables = (pages: readonly DeskRulesPage[]): RandomTable[] =>
	pages.flatMap(tablesOf);

export function rollTable(
	table: RandomTable,
	random: () => number = Math.random
): { face: number; sides: number; text: string } {
	const sides = Math.max(...table.rows.map((row) => row.to));
	// Only the faces a row answers to are drawn: a gap in the ranges belongs to nobody.
	const faces = table.rows.flatMap((row) =>
		Array.from({ length: row.to - row.from + 1 }, (_, i) => ({ face: row.from + i, row }))
	);
	const { face, row } = faces[Math.floor(random() * faces.length)];
	return { face, sides, text: row.text };
}

const NAMES = /^(?:nomi|names?)\b|\bnames$/;

/** The GM's own lists of names: a list under a heading, or on a page, called names. `about` picks
 * one: "nani", "taverne". */
export function nameLists(pages: readonly DeskRulesPage[]): RandomTable[] {
	return pages.flatMap((page) => {
		const named = NAMES.test(fold(page.title));
		return tablesOf(page).filter((table) => named || NAMES.test(fold(table.title)));
	});
}

const stem = (word: string) => (word.length > 3 ? word.slice(0, -1) : word);

export function listFor(lists: readonly RandomTable[], about: string): RandomTable | null {
	if (!about) return null;
	const words = fold(about).split(' ').map(stem);
	return (
		lists.find((list) => {
			const title = fold(list.title);
			return words.every((word) => title.includes(word));
		}) ?? null
	);
}

const TITLES =
	/^(?:madre|padre|sir|ser|lady|lord|capitano|captain|mother|father|frate|suor|don|messer|dama|re|regina|king|queen)$/i;
const PARTICLE = /^(?:di|de|da|del|della|dei|von|van|of|the|il|la|lo)$/i;

/** New names for people from the parts of the world's own, never one already taken. */
export function mixedNames(names: readonly string[], count: number, seed: number): string[] {
	const firsts: string[] = [];
	const lasts: string[] = [];
	for (const name of names) {
		const parts = name.split(/\s+/).filter((part) => !TITLES.test(part) && !PARTICLE.test(part));
		if (parts.length < 2 || !parts.every((part) => /^\p{Lu}/u.test(part))) continue;
		firsts.push(parts[0]);
		lasts.push(parts[parts.length - 1]);
	}
	const taken = new Set(names.map(fold));
	const made: string[] = [];
	// Two strides that share no divisor walk every pair before one repeats.
	for (let i = 0; made.length < count && i < firsts.length * lasts.length; i++) {
		const at = seed + i;
		const name = `${firsts[(at * 7 + 1) % firsts.length]} ${lasts[(at * 3 + 2 + Math.floor(at / firsts.length)) % lasts.length]}`;
		if (!taken.has(fold(name))) {
			taken.add(fold(name));
			made.push(name);
		}
	}
	return made;
}

/** `count` names of a list, from `seed` on. */
export function fromList(list: RandomTable, count: number, seed: number): string[] {
	return Array.from(
		{ length: Math.min(count, list.rows.length) },
		(_, i) => list.rows[(seed + i) % list.rows.length].text
	);
}
