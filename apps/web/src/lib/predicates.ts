/**
 * LOR-1231: the characteristics of a predicate as a screen reads them, in one shape for the
 * three places that show them: the relations catalogue, the form that proposes one, and the
 * proposal card that asks the GM to accept one. The flags are the four booleans a
 * `relation_type` row carries; what a flag means in words lives in the i18n bundle
 * (`universe.relations.predicate.flag`), not here.
 *
 * No `@canonry/db` runtime beyond `@canonry/db/schema`'s pure types, so a component can import
 * this.
 */
import type { PredicateObjectKind, PredicateValueType } from '@canonry/db/schema';

export type PredicateFlag = 'symmetric' | 'transitive' | 'functional' | 'temporal';

/** The flags in the order every screen lists them. */
export const PREDICATE_FLAGS: readonly PredicateFlag[] = [
	'symmetric',
	'transitive',
	'functional',
	'temporal'
];

export const PREDICATE_VALUE_TYPES: readonly PredicateValueType[] = ['text', 'number', 'boolean'];

export interface PredicateCharacteristics {
	objectKind: PredicateObjectKind;
	valueType: PredicateValueType | null;
	symmetric: boolean;
	transitive: boolean;
	functional: boolean;
	temporal: boolean;
	/** How the predicate reads backwards when that is a row of its own: itself (symmetric) or
	 * another predicate, named when the screen knows its label. Null when the inverse is only
	 * a label, which is the ordinary case. */
	inverse: { kind: 'self' } | { kind: 'other'; label: string | null } | null;
	/** Who wrote it, for a proposal: `gm` for a predicate a GM wrote on the relations page,
	 * `import` for a vocabulary question the import's resolver asked. Null for a row that is
	 * already in the catalogue. */
	origin: 'gm' | 'import' | null;
}

/** The flags a predicate has, in display order. */
export function characteristicFlags(c: PredicateCharacteristics): PredicateFlag[] {
	return PREDICATE_FLAGS.filter((flag) => c[flag]);
}

/** What a catalogue row says about itself. `inverseLabel` is the label of the row it names
 * as its inverse, when the caller has it. */
export function characteristicsOfRow(
	row: {
		id: string;
		symmetric: boolean;
		transitive: boolean;
		functional: boolean;
		temporal: boolean;
		objectKind: PredicateObjectKind;
		valueType: PredicateValueType | null;
		inverseOf: string | null;
	},
	inverseLabel: string | null
): PredicateCharacteristics {
	return {
		objectKind: row.objectKind,
		valueType: row.valueType,
		symmetric: row.symmetric,
		transitive: row.transitive,
		functional: row.functional,
		temporal: row.temporal,
		inverse:
			row.inverseOf === null
				? null
				: row.inverseOf === row.id
					? { kind: 'self' }
					: { kind: 'other', label: inverseLabel },
		origin: null
	};
}
