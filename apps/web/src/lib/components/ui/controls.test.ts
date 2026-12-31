/**
 * What the shared controls promise a reader, checked on the markup they render
 * (LOR-1592): a status is words and an icon, a kind is a shape, and a busy button
 * keeps its place and says what it is doing.
 */
import { SHIPPED_ENTITY_KIND_KEYS } from '@canonry/db/schema';
import { createRawSnippet } from 'svelte';
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import Badge from './badge/badge.svelte';
import Button from './button/button.svelte';
import KindSymbol from './kind-symbol/kind-symbol.svelte';

const words = (text: string) => createRawSnippet(() => ({ render: () => `<span>${text}</span>` }));

describe('Badge', () => {
	it.each(['ok', 'warn', 'danger', 'info', 'lore'] as const)(
		'draws an icon beside the words of a %s status',
		(variant) => {
			const { body } = render(Badge, { props: { variant, children: words('Saved') } });
			expect(body).toContain('<svg');
			expect(body).toContain('Saved');
		}
	);

	it('gives a label that is not a status no icon', () => {
		const { body } = render(Badge, { props: { children: words('Character') } });
		expect(body).not.toContain('<svg');
	});
});

describe('KindSymbol', () => {
	it('draws a different shape for every shipped kind', () => {
		const shapes = SHIPPED_ENTITY_KIND_KEYS.map((kind) => {
			const { body } = render(KindSymbol, { props: { kind } });
			// The svg's children are the shape; its classes name the icon and would make
			// this pass without comparing anything drawn.
			return body.slice(body.indexOf('>', body.indexOf('<svg')), body.indexOf('</svg>'));
		});
		expect(new Set(shapes).size).toBe(SHIPPED_ENTITY_KIND_KEYS.length);
	});

	it('rings the entry in hand in ink and a proposed one in dashed amber', () => {
		const body = (props: object) =>
			render(KindSymbol, { props: { kind: 'faction' as const, ...props } }).body;
		expect(body({ here: true })).toContain('stroke="var(--color-ink)"');
		expect(body({ here: true })).not.toContain('stroke-dasharray');
		expect(body({ proposed: true })).toContain('stroke="var(--color-lore-line)"');
		expect(body({ proposed: true })).toContain('stroke-dasharray');
		expect(body({})).toContain('text-kind-faction');
		expect(body({})).not.toContain('var(--color-ink)');
	});

	it('names the kind when nothing beside it does, and is silent otherwise', () => {
		const named = render(KindSymbol, { props: { kind: 'place', label: 'Place' } }).body;
		expect(named).toContain('role="img"');
		expect(named).toContain('aria-label="Place"');
		const beside = render(KindSymbol, { props: { kind: 'place' } }).body;
		expect(beside).not.toContain('role="img"');
		expect(beside).toContain('aria-hidden="true"');
	});
});

describe('Button while busy', () => {
	const props = { type: 'submit' as const, busyLabel: 'Saving', children: words('Save') };

	it('says it is busy and stays focusable rather than disabled', () => {
		const { body } = render(Button, { props: { ...props, busy: true } });
		expect(body).toContain('aria-busy="true"');
		expect(body).not.toMatch(/<button[^>]*\sdisabled(?![:\w-])/);
	});

	it('holds both labels in one place before and during, so its width cannot change', () => {
		for (const busy of [false, true]) {
			const { body } = render(Button, { props: { ...props, busy } });
			expect(body, `busy=${busy}`).toContain('Save');
			expect(body, `busy=${busy}`).toContain('Saving');
			// Exactly one of the two is hidden at any time.
			expect(body.match(/\binvisible\b/g), `busy=${busy}`).toHaveLength(1);
		}
	});

	it('keeps its own name in the accessibility tree when it has no busy label', () => {
		const { body } = render(Button, { props: { busy: true, children: words('Export') } });
		expect(body).toContain('Export');
		expect(body).not.toMatch(/\binvisible\b/);
	});
});
