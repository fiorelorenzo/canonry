/**
 * Where each kind of entry is listed on the players' wiki (LOR-2273): who in People (characters
 * and factions), where in Places, and objects and events under Other. Sessions are the diary's. A
 * universe's own kind goes with the shipped kind it renders as.
 */
import type { ShippedEntityKind } from '@canonry/db/schema';

export const SECTIONS = {
	people: ['character', 'faction'],
	places: ['place'],
	other: ['item', 'event']
} as const satisfies Record<string, readonly ShippedEntityKind[]>;

export type Section = keyof typeof SECTIONS;

export function isSection(value: string): value is Section {
	return Object.hasOwn(SECTIONS, value);
}

export function sectionOf(kind: ShippedEntityKind): Section | undefined {
	return (Object.keys(SECTIONS) as Section[]).find((section) =>
		(SECTIONS[section] as readonly ShippedEntityKind[]).includes(kind)
	);
}
