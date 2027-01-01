/** LOR-2266: one focus ring, set once in the token layer (2px of the focus colour, hugging a
 * field), and no component drawing a thicker or a second one over it. */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('..', import.meta.url));
const TOKENS = readFileSync(
	fileURLToPath(new URL('../../../../packages/tokens/src/tokens.css', import.meta.url)),
	'utf-8'
);

function sources(dir = '', out: string[] = []): string[] {
	for (const entry of readdirSync(`${SRC}${dir}`, { withFileTypes: true })) {
		const rel = `${dir}${entry.name}`;
		if (entry.isDirectory()) sources(`${rel}/`, out);
		else if (entry.name.endsWith('.svelte') && !rel.startsWith('routes/dev/')) out.push(rel);
	}
	return out;
}

/** A thick or half-drawn ring, or a field moving the ring off its edge. */
const SECOND_RING =
	/focus(-visible|-within)?:(ring-[34]|outline-[34]|border-focus|border-ring|outline-offset-0)/;

describe('the focus ring', () => {
	it('is 2px of the focus colour, hugging a field', () => {
		expect(TOKENS).toMatch(/:focus-visible \{\s*outline: 2px solid var\(--color-focus\);/);
		expect(TOKENS).toMatch(/textarea,[\s\S]*?\):focus-visible,?[\s\S]*?outline-offset: -1\.5px;/);
	});

	it('is the only one a component draws', () => {
		const found = sources().flatMap((file) =>
			readFileSync(`${SRC}${file}`, 'utf-8')
				.split('\n')
				.flatMap((line, i) => (SECOND_RING.test(line) ? [`${file}:${i + 1}`] : []))
		);
		expect(found).toEqual([]);
	});
});
