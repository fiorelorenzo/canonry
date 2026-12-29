import type { Interval } from '../interval.js';
import type { FlagClaimEvidence, FlagClaimSource, RuleFlagEvidence } from './evidence.js';
import type { DomainRangeViolation, FlagRule } from './types.js';

// LOR-1306, guardrail 7: every word a constraint flag says is written here, once, in each of the
// interface languages, as templates over data. The wording is the question the product asks ("X
// has two values, which one holds?") and never a verdict on the canon: nothing here says that
// something is or is not consistent, valid, verified or free of contradictions, and
// `vocabulary.ts` is the check that holds every string below to that (a test walks them all).
//
// Names, predicate labels and quotes are the GM's own words and are never translated (SPEC.md
// §17): they are filled in as they were written, between quotation marks where a label is read.

export const FLAG_LOCALES = ['en', 'it'] as const;
export type FlagLocale = (typeof FLAG_LOCALES)[number];

export interface FlagStrings {
	/** The question each rule puts, with `{placeholders}`. */
	reason: Record<FlagRule, string>;
	/** Why a claim does not fit its predicate, one sentence per violation. */
	why: Record<DomainRangeViolation, string>;
	/** What a value type is called. */
	valueType: Record<'text' | 'number' | 'boolean', string>;
	/** A time span, as it follows a verb. */
	when: {
		at: string;
		from: string;
		until: string;
		between: string;
		/** A single session, after "begins": "in session 6". */
		inSession: string;
	};
	/** Who said a claim. */
	source: Record<FlagClaimSource, string>;
	/** One claim, as a line: `{subject} {predicate} {object}` and when. */
	claimLine: string;
	/** Between the kinds a predicate takes. */
	listSeparator: string;
	/** Before the last of a list of names. */
	listAnd: string;
}

export const FLAG_STRINGS: Record<FlagLocale, FlagStrings> = {
	en: {
		reason: {
			functional_overlap:
				'{predicate} takes one value at a time, and {subject} has two {when}: {first} and {second}.',
			two_places:
				'{subject} is placed in {first} and in {second} {when}, and neither is part of the other.',
			two_holders: '{subject} has more than one person in command {when}: {names}.',
			acts_after_end: '{subject} is marked {ending} {from}, and {claim} begins {at}, after that.',
			domain_range: '{claim} does not fit {predicate}: {why}.'
		},
		why: {
			subjectNotInDomain:
				'{subject} is of the kind {kind}, and {predicate} takes {allowed} as its subject',
			objectNotInRange:
				'{object} is of the kind {kind}, and {predicate} takes {allowed} as its object',
			valueTypeMismatch: '{predicate} takes a {valueType} value'
		},
		valueType: { text: 'text', number: 'number', boolean: 'true or false' },
		when: {
			at: 'at session {n}',
			from: 'from session {n}',
			until: 'until session {n}',
			between: 'from session {from} to session {to}',
			inSession: 'in session {n}'
		},
		source: {
			gm: 'Asserted by the GM',
			proposal: 'Written from an accepted proposal',
			import: 'Written from an accepted import',
			reading: 'Read from the text',
			session: 'Taken from a played session'
		},
		claimLine: '{subject} {predicate} {object} {when}',
		listSeparator: ', ',
		listAnd: ' and '
	},
	it: {
		reason: {
			functional_overlap:
				'{predicate} ha un solo valore alla volta, e {subject} ne ha due {when}: {first} e {second}.',
			two_places:
				'{subject} risulta in {first} e in {second} {when}, e nessuno dei due fa parte dell\u2019altro.',
			two_holders: '{subject} ha più di una persona al comando {when}: {names}.',
			acts_after_end:
				'{subject} \u00e8 segnato come {ending} {from}, e {claim} comincia {at}, dopo.',
			domain_range: '{claim} non rientra in {predicate}: {why}.'
		},
		why: {
			subjectNotInDomain:
				'{subject} \u00e8 di tipo {kind}, e {predicate} accetta come soggetto {allowed}',
			objectNotInRange:
				'{object} \u00e8 di tipo {kind}, e {predicate} accetta come oggetto {allowed}',
			valueTypeMismatch: '{predicate} accetta un valore di tipo {valueType}'
		},
		valueType: { text: 'testo', number: 'numero', boolean: 'vero o falso' },
		when: {
			at: 'alla sessione {n}',
			from: 'dalla sessione {n}',
			until: 'fino alla sessione {n}',
			between: 'dalla sessione {from} alla sessione {to}',
			inSession: 'nella sessione {n}'
		},
		source: {
			gm: 'Indicato dal GM',
			proposal: 'Scritto da una proposta accettata',
			import: 'Scritto da un\u2019importazione accettata',
			reading: 'Letto dal testo',
			session: 'Preso da una sessione giocata'
		},
		claimLine: '{subject} {predicate} {object} {when}',
		listSeparator: ', ',
		listAnd: ' e '
	}
};

/** Fills `{name}` in a template. A name with no value is left empty, and the space it leaves
 * before a stop or a comma, and doubled spaces, are closed. */
export function fill(template: string, values: Record<string, string>): string {
	return template
		.replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? '')
		.replace(/\s+([,.:;])/g, '$1')
		.replace(/\s{2,}/g, ' ')
		.trim();
}

/** A quoted label, marked the same way in both languages. */
function quoted(label: string): string {
	return `\u201c${label}\u201d`;
}

/** A span of sessions as it follows a verb: "from session 3", "until session 5", "from session 3 to
 * session 5", "at session 4"; nothing for no session at all. */
export function renderWhen(interval: Interval, locale: FlagLocale): string {
	const when = FLAG_STRINGS[locale].when;
	const { validFrom: from, validTo: to } = interval;
	if (from === null && to === null) return '';
	if (from !== null && to !== null) {
		return from === to
			? fill(when.at, { n: String(from) })
			: fill(when.between, { from: String(from), to: String(to) });
	}
	return from !== null ? fill(when.from, { n: String(from) }) : fill(when.until, { n: String(to) });
}

function objectOf(claim: FlagClaimEvidence): string {
	return 'entity' in claim.object ? claim.object.entity.name : String(claim.object.value);
}

/** One claim as a line a GM can read at a glance: "Aldric Vane "located in" Valdoria from session
 * 2". Not a sentence of anybody's text: that is the quote, shown beside it when there is one. */
export function renderClaimLine(claim: FlagClaimEvidence, locale: FlagLocale): string {
	return fill(FLAG_STRINGS[locale].claimLine, {
		subject: claim.subject.name,
		predicate: quoted(claim.predicate.label),
		object: objectOf(claim),
		when: renderWhen(claim, locale)
	});
}

/** Who said a claim. */
export function renderSource(source: FlagClaimSource, locale: FlagLocale): string {
	return FLAG_STRINGS[locale].source[source];
}

/** The question a flag puts, in `locale`. */
export function renderFlagReason(evidence: RuleFlagEvidence, locale: FlagLocale): string {
	const strings = FLAG_STRINGS[locale];
	const [first, second] = evidence.claims;
	const subject = evidence.subject.name;
	const predicate = first ? quoted(first.predicate.label) : '';
	switch (evidence.rule) {
		case 'two_holders': {
			const names = evidence.claims.map((claim) => claim.subject.name);
			return fill(strings.reason.two_holders, {
				subject,
				names: [names.slice(0, -1).join(strings.listSeparator), ...names.slice(-1)]
					.filter(Boolean)
					.join(strings.listAnd),
				when: evidence.overlap ? renderWhen(evidence.overlap, locale) : ''
			});
		}
		case 'functional_overlap':
		case 'two_places':
			return fill(strings.reason[evidence.rule], {
				subject,
				predicate,
				first: first ? objectOf(first) : '',
				second: second ? objectOf(second) : '',
				when: evidence.overlap ? renderWhen(evidence.overlap, locale) : ''
			});
		case 'acts_after_end': {
			const ending = first;
			return fill(strings.reason.acts_after_end, {
				subject,
				ending: quoted(evidence.ending ?? (ending ? objectOf(ending) : '')),
				from: ending ? fill(strings.when.from, { n: String(ending.validFrom ?? '') }) : '',
				claim: second ? renderClaimLine({ ...second, validFrom: null, validTo: null }, locale) : '',
				at: second ? fill(strings.when.inSession, { n: String(second.validFrom ?? '') }) : ''
			});
		}
		case 'domain_range': {
			const constraint = evidence.constraint;
			const why = evidence.violations.map((violation) =>
				fill(strings.why[violation], {
					subject,
					object: first ? objectOf(first) : '',
					kind:
						(violation === 'subjectNotInDomain'
							? constraint?.subjectKind
							: constraint?.objectKind) ?? '',
					predicate,
					allowed: (violation === 'subjectNotInDomain'
						? (constraint?.allowedFrom ?? [])
						: (constraint?.allowedTo ?? [])
					).join(strings.listSeparator),
					valueType: constraint?.valueType
						? (strings.valueType[constraint.valueType as 'text' | 'number' | 'boolean'] ??
							constraint.valueType)
						: ''
				})
			);
			return fill(strings.reason.domain_range, {
				claim: first ? renderClaimLine(first, locale) : '',
				predicate,
				why: why.join('; ')
			});
		}
	}
}
