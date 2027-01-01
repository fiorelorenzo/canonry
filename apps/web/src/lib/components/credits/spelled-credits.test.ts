import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOCALES, messages } from '#lib/i18n/index.ts';

/**
 * LOR-2268: a cost in credits is the sign and a number (`Cost`), never the words. This fails on a
 * message or a component that spells an amount out.
 */

/** "2 credits", "${n} crediti", "a credit", "un credito". */
const AMOUNT = /(?:\d|\}|\b(?:a|one|an|un|uno)\b)[ \t]*(?:credits?|credito|crediti)\b/i;

/** Where words are right: the cost's own accessible names, the pages that explain billing and
 * the account's keys, legal and mailed text, and the staff's own screens. */
const MESSAGES_ALLOWED = /^(?:credits|mail|admin|settings\.(?:billing|keys|account|delete))\./;
/** Refusals that name no figure: "not enough credits" is a sentence, not a cost. */
const NOT_A_FIGURE = /not enough credits|crediti insufficienti/i;

const SAMPLES: unknown[][] = [
	[2, 2, 2, 2],
	[1, 1, 1, 1],
	[0, 0, 0, 0],
	['x', 2, 2, 2],
	[2, 'x', 2, 2]
];

/** Every sentence a catalogue can say, by its key. */
function* sentences(node: unknown, key: string): Generator<[string, string]> {
	if (typeof node === 'string') yield [key, node];
	else if (typeof node === 'function') {
		for (const args of SAMPLES) {
			let said: unknown;
			try {
				said = (node as (...a: unknown[]) => unknown)(...args);
			} catch {
				// Not a signature these samples fit; another one will.
				continue;
			}
			yield* sentences(said, key);
		}
	} else if (node && typeof node === 'object') {
		for (const [name, child] of Object.entries(node)) {
			yield* sentences(child, key ? `${key}.${name}` : name);
		}
	}
}

const SRC = path.resolve(import.meta.dirname, '../../..');
const COMPONENTS_ALLOWED =
	/^(?:routes\/(?:admin|dev|privacy|settings\/(?:billing|keys|account|delete))\/|lib\/components\/(?:docs|credits)\/)/;

function components(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) return components(full);
		return entry.name.endsWith('.svelte') ? [full] : [];
	});
}

describe('a cost is a sign and a number, never the words', () => {
	it.each(LOCALES)('holds in every message outside billing (%s)', (locale) => {
		const spelled = new Set<string>();
		for (const [key, said] of sentences(messages(locale), '')) {
			if (MESSAGES_ALLOWED.test(key) || NOT_A_FIGURE.test(said)) continue;
			if (AMOUNT.test(said)) spelled.add(`${key}: ${said}`);
		}
		expect([...spelled]).toEqual([]);
	});

	it('holds in every component outside billing', () => {
		const spelled = components(SRC).flatMap((file) => {
			const name = path.relative(SRC, file);
			if (COMPONENTS_ALLOWED.test(name)) return [];
			const markup = readFileSync(file, 'utf8')
				.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/g, '')
				.replace(/\/\*[\s\S]*?\*\//g, '');
			return markup
				.split('\n')
				.filter((line) => AMOUNT.test(line))
				.map((line) => `${name}: ${line.trim()}`);
		});
		expect(spelled).toEqual([]);
	});
});
