import { describe, expect, it } from 'vitest';
import {
	FLAG_LOCALES,
	FLAG_RULES,
	FLAG_STRINGS,
	flagTemplateStrings,
	forbiddenFlagVocabulary,
	renderClaimLine,
	renderFlagReason,
	renderSource,
	renderWhen,
	type FlagClaimEvidence,
	type RuleFlagEvidence
} from './index.js';

const ref = (id: string, name: string) => ({ id, name });
function claim(over: Partial<FlagClaimEvidence> = {}): FlagClaimEvidence {
	return {
		claimId: 'c',
		sourceKind: 'gm',
		subject: ref('s', 'Aldric Vane'),
		predicate: { id: 'p', key: 'located_in', label: 'located in' },
		object: { entity: ref('o', 'Valdoria') },
		validFrom: null,
		validTo: null,
		validLabel: null,
		quote: null,
		...over
	};
}
const second = claim({ object: { entity: ref('o2', 'Cairnmouth') }, validFrom: 6 });
const SAMPLES: Record<string, RuleFlagEvidence> = {
	functional_overlap: {
		version: 1,
		rule: 'functional_overlap',
		key: 'k',
		subject: ref('s', 'Aldric Vane'),
		claims: [claim({ object: { value: 'Captain' } }), claim({ object: { value: 'Warden' } })],
		overlap: { validFrom: 5, validTo: null },
		ending: null,
		violations: [],
		constraint: null
	},
	two_places: {
		version: 1,
		rule: 'two_places',
		key: 'k',
		subject: ref('s', 'Aldric Vane'),
		claims: [claim(), second],
		overlap: { validFrom: 6, validTo: 6 },
		ending: null,
		violations: [],
		constraint: null
	},
	acts_after_end: {
		version: 1,
		rule: 'acts_after_end',
		key: 'k',
		subject: ref('s', 'Aldric Vane'),
		claims: [
			claim({
				predicate: { id: 'st', key: 'status', label: 'status' },
				object: { value: 'dead' },
				validFrom: 4
			}),
			claim({
				predicate: { id: 'e', key: 'employs', label: 'employs' },
				object: { entity: ref('b', 'Bryn Oswald') },
				validFrom: 6
			})
		],
		overlap: { validFrom: 6, validTo: null },
		ending: 'dead',
		violations: [],
		constraint: null
	},
	domain_range: {
		version: 1,
		rule: 'domain_range',
		key: 'k',
		subject: ref('s', 'Aldric Vane'),
		claims: [claim()],
		overlap: null,
		ending: null,
		violations: ['subjectNotInDomain', 'objectNotInRange', 'valueTypeMismatch'],
		constraint: {
			allowedFrom: ['place'],
			allowedTo: ['faction'],
			subjectKind: 'character',
			objectKind: 'place',
			valueType: 'number'
		}
	}
};

describe('what a flag says', () => {
	it('has a sample for every rule', () => {
		expect(Object.keys(SAMPLES).sort()).toEqual([...FLAG_RULES].sort());
	});

	it('quotes both claims by name and fills every placeholder, in both languages', () => {
		for (const locale of FLAG_LOCALES) {
			for (const evidence of Object.values(SAMPLES)) {
				const reason = renderFlagReason(evidence, locale);
				expect(reason, `${locale} ${evidence.rule}`).not.toMatch(/[{}]/);
				expect(reason).toContain('Aldric Vane');
			}
		}
		expect(renderFlagReason(SAMPLES.two_places!, 'en')).toBe(
			'Aldric Vane is placed in Valdoria and in Cairnmouth at session 6, and neither is part of the other.'
		);
		expect(renderFlagReason(SAMPLES.acts_after_end!, 'it')).toBe(
			'Aldric Vane \u00e8 segnato come \u00abdead\u00bb dalla sessione 4, e Aldric Vane \u00abemploys\u00bb Bryn Oswald comincia nella sessione 6, dopo.'
		);
	});

	it('writes a claim as a line with its sessions, and who said it', () => {
		expect(renderClaimLine(claim({ validFrom: 2, validTo: 5 }), 'en')).toBe(
			'Aldric Vane \u201clocated in\u201d Valdoria from session 2 to session 5'
		);
		expect(renderClaimLine(claim({ validTo: 5 }), 'it')).toBe(
			'Aldric Vane \u00ablocated in\u00bb Valdoria fino alla sessione 5'
		);
		expect(renderWhen({ validFrom: 4, validTo: 4 }, 'en')).toBe('at session 4');
		expect(renderWhen({ validFrom: null, validTo: null }, 'it')).toBe('');
		expect(renderSource('reading', 'it')).toBe('Letto dal testo');
	});

	// Guardrail 7: the check this card exists to hold. Every template, and every rendered flag,
	// in both languages, uses none of the words that would promise a consistent canon.
	it('never says anything that promises consistency, in any template or rendered flag, en and it', () => {
		const offenders: string[] = [];
		for (const { path, text } of flagTemplateStrings()) {
			for (const word of forbiddenFlagVocabulary(text)) offenders.push(`${path}: ${word}`);
		}
		for (const locale of FLAG_LOCALES) {
			for (const evidence of Object.values(SAMPLES)) {
				const texts = [
					renderFlagReason(evidence, locale),
					...evidence.claims.map((c) => renderClaimLine(c, locale)),
					...evidence.claims.map((c) => renderSource(c.sourceKind, locale))
				];
				for (const text of texts) {
					for (const word of forbiddenFlagVocabulary(text)) {
						offenders.push(`${locale} ${evidence.rule}: ${text} (${word})`);
					}
				}
			}
		}
		expect(offenders).toEqual([]);
		expect(flagTemplateStrings().length).toBeGreaterThan(40);
		expect(Object.keys(FLAG_STRINGS).sort()).toEqual([...FLAG_LOCALES].sort());
	});

	it('does catch the vocabulary it is there to catch, so a pass means something', () => {
		for (const text of [
			'The canon is consistent.',
			'No contradictions found.',
			'Verified against the claims.',
			'This is a coherent canon',
			'inconsistent with',
			'Il canone \u00e8 coerente.',
			'Nessuna contraddizione trovata.',
			'Tutto a posto: verificato.',
			'La coerenza del mondo',
			'valid canon',
			'Contradiction detected (92%)'
		]) {
			expect(forbiddenFlagVocabulary(text), text).not.toEqual([]);
		}
		for (const text of [
			'Aldric Vane is placed in Valdoria and in Cairnmouth at session 6.',
			'dalla sessione 4',
			'Read from the text'
		]) {
			expect(forbiddenFlagVocabulary(text), text).toEqual([]);
		}
	});
});
