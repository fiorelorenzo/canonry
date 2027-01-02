/**
 * LOR-1316: the calls the contract suite (`contract.test.ts`) runs through both adapters, one set
 * per tool of `ALL_TOOLS`. The suite fails when a tool has no set here and when a set here names no
 * tool, so adding a tool to the registry means writing its calls in this file.
 *
 * A call is declared with the outcome it is expected to end in. The suite checks that both
 * adapters reach that outcome and that they reach the same one, so a case that drifts (a tool
 * that stops refusing, an audience that starts seeing more) fails on the declaration even when the
 * two adapters still agree with each other.
 *
 * Every tool has, at least:
 * - `ok`: a call that succeeds, as the GM;
 * - `invalid`: an input its schema turns away;
 * - `refused`: a call the tool itself refuses (`not_found`, `forbidden`, or `invalid_input` for a
 *   value the schema allows and the world does not), or the reason it has no refusal;
 * - `table`: the same tool as somebody who is not the GM, which is where a tool's audience logic
 *   decides what it shows and what it refuses.
 */
import type { ToolErrorCode } from '@canonry/tools';
import type { World } from '@canonry/tools/testing';

export type Audience = 'gm' | 'table';

export type Expected = 'ok' | ToolErrorCode;

export interface ContractCase {
	/** What this call is for, shown in the test's name. */
	label: string;
	audience: Audience;
	expect: Expected;
	input: (world: World) => Record<string, unknown>;
	/** Set on a call the tool's schema rejects: the field it names. The MCP SDK checks arguments
	 * before the adapter runs, so such a call is refused in its own words over MCP (difference 3
	 * in `contract.test.ts`); every other call must be answered identically. */
	field?: string;
	/** Run it twice and compare both answers on both adapters: a propose tool answers a retry
	 * differently from a first call. */
	twice?: true;
}

export interface ToolCases {
	ok: ContractCase[];
	invalid: ContractCase[];
	/** Refusals the tool decides. A tool that never refuses says why instead. */
	refused: ContractCase[] | { none: string };
	table: ContractCase[];
}

const ALDRIC_SENTENCE = 'Aldric Vane was dismissed from the Harbour Watch after the Sable Winter.';
const VALDORIA_SENTENCE = 'Valdoria is a port city on the Sable Strait.';
const WATCH_SENTENCE = 'The Harbour Watch keeps the quays of Valdoria.';

const entryEvidence = (entry: string, quote: string) => [{ type: 'entry', entry, quote }];

const gm = (label: string, expected: Expected, input: ContractCase['input']): ContractCase => ({
	label,
	audience: 'gm',
	expect: expected,
	input
});

/** An input the schema rejects, naming the field it rejects it on. */
const invalid = (label: string, field: string, input: ContractCase['input']): ContractCase => ({
	...gm(label, 'invalid_input', input),
	field
});

const table = (label: string, expected: Expected, input: ContractCase['input']): ContractCase => ({
	label,
	audience: 'table',
	expect: expected,
	input
});

export const CASES: Record<string, ToolCases> = {
	search_canon: {
		ok: [
			gm('finds what the world says about a name', 'ok', () => ({ query: 'Harbour Watch' })),
			gm('finds nothing and says so', 'ok', () => ({ query: 'no such thing anywhere' }))
		],
		invalid: [invalid('an empty query', 'query', () => ({ query: '' }))],
		refused: { none: 'a search that finds nothing answers with an empty list, never a refusal' },
		table: [
			table('does not find a secret', 'ok', () => ({ query: 'Drowned Concord' })),
			table('finds what the players know', 'ok', () => ({ query: 'Harbour Watch' }))
		]
	},
	get_entry: {
		ok: [
			gm('an entry in full, secret included', 'ok', (w) => ({ entry: w.e.aldric })),
			gm('an entry the table has not discovered, in full', 'ok', (w) => ({ entry: w.e.cairn }))
		],
		invalid: [invalid('no entry named', 'entry', () => ({}))],
		refused: [gm('an entry that does not exist', 'not_found', () => ({ entry: 'no-such-entry' }))],
		table: [
			table('a discovered entry, secrets stripped', 'ok', (w) => ({ entry: w.e.aldric })),
			table('an undiscovered entry is a gap', 'ok', (w) => ({ entry: w.e.cairn })),
			table('a GM-only entry answers like a missing one', 'not_found', (w) => ({
				entry: w.e.vault
			}))
		]
	},
	list_entries: {
		ok: [
			gm('every entry', 'ok', () => ({})),
			gm('one kind, with a name filter', 'ok', () => ({ kind: 'place', nameContains: 'val' })),
			gm('a page past the end', 'ok', () => ({ limit: 2, offset: 50 }))
		],
		invalid: [invalid('a limit of zero', 'limit', () => ({ limit: 0 }))],
		refused: [gm('a kind the world does not have', 'invalid_input', () => ({ kind: 'dragon' }))],
		table: [table('the players’ view of the list', 'ok', () => ({}))]
	},
	entity_claims: {
		ok: [
			gm('every claim about an entry', 'ok', (w) => ({ entry: w.e.aldric })),
			gm('outgoing claims of one predicate', 'ok', (w) => ({
				entry: w.e.aldric,
				direction: 'out',
				predicate: 'member_of'
			}))
		],
		invalid: [
			invalid('a direction that does not exist', 'direction', (w) => ({
				entry: w.e.aldric,
				direction: 'sideways'
			}))
		],
		refused: [
			gm('an entry that does not exist', 'not_found', () => ({ entry: 'no-such-entry' })),
			gm('a predicate the world does not have', 'invalid_input', (w) => ({
				entry: w.e.aldric,
				predicate: 'is_taller_than'
			}))
		],
		table: [
			table('only what the players have discovered', 'ok', (w) => ({ entry: w.e.aldric })),
			table('a GM-only entry answers like a missing one', 'not_found', (w) => ({
				entry: w.e.vault
			}))
		]
	},
	neighbours: {
		ok: [
			gm('two hops from an entry', 'ok', (w) => ({ entry: w.e.aldric, hops: 2 })),
			gm('one predicate only', 'ok', (w) => ({ entry: w.e.watch, predicates: ['located_in'] }))
		],
		invalid: [invalid('zero hops', 'hops', (w) => ({ entry: w.e.aldric, hops: 0 }))],
		refused: [gm('an entry that does not exist', 'not_found', () => ({ entry: 'no-such-entry' }))],
		table: [
			table('the walk follows only what the players know', 'ok', (w) => ({
				entry: w.e.valdoria,
				hops: 2
			})),
			table('a GM-only entry answers like a missing one', 'not_found', (w) => ({
				entry: w.e.vault
			}))
		]
	},
	world_at_session: {
		ok: [
			gm('the world at a session', 'ok', (w) => ({ session: w.e.session4 })),
			gm('narrowed to one entry', 'ok', (w) => ({ session: w.e.session3, entry: w.e.aldric }))
		],
		invalid: [invalid('no session named', 'session', () => ({}))],
		refused: [
			gm('a session that does not exist', 'not_found', () => ({ session: 'no-such-session' })),
			gm('an entry that is not a session', 'invalid_input', (w) => ({ session: w.e.aldric }))
		],
		table: [
			table('the GM’s timeline is not the table’s', 'forbidden', (w) => ({ session: w.e.session4 }))
		]
	},
	open_flags: {
		ok: [
			gm('every open flag', 'ok', () => ({})),
			gm('the flags of one entry', 'ok', (w) => ({ entry: w.e.aldric }))
		],
		invalid: [invalid('a limit of zero', 'limit', () => ({ limit: 0 }))],
		refused: [gm('an entry that does not exist', 'not_found', () => ({ entry: 'no-such-entry' }))],
		table: [table('the review queue is not the table’s', 'forbidden', () => ({}))]
	},
	pending_proposals: {
		ok: [
			gm('every pending proposal', 'ok', () => ({})),
			gm('one kind of proposal', 'ok', () => ({ kind: 'update' }))
		],
		invalid: [invalid('a kind that does not exist', 'kind', () => ({ kind: 'delete' }))],
		refused: [gm('an entry that does not exist', 'not_found', () => ({ entry: 'no-such-entry' }))],
		table: [table('the review queue is not the table’s', 'forbidden', () => ({}))]
	},
	waiting_decisions: {
		ok: [gm('the whole list', 'ok', () => ({}))],
		invalid: [invalid('a limit of zero', 'limit', () => ({ limit: 0 }))],
		refused: { none: 'a list has nothing to refuse its GM, only the table is turned away' },
		table: [table('the list is not the table’s', 'forbidden', () => ({}))]
	},
	unwritten_names: {
		ok: [gm('the whole list', 'ok', () => ({}))],
		invalid: [invalid('a limit of zero', 'limit', () => ({ limit: 0 }))],
		refused: { none: 'a list has nothing to refuse its GM, only the table is turned away' },
		table: [table('the list is not the table’s', 'forbidden', () => ({}))]
	},
	recent_changes: {
		ok: [gm('the whole list', 'ok', () => ({}))],
		invalid: [invalid('a limit of zero', 'limit', () => ({ limit: 0 }))],
		refused: { none: 'a list has nothing to refuse its GM, only the table is turned away' },
		table: [table('the list is not the table’s', 'forbidden', () => ({}))]
	},
	players_know: {
		ok: [gm('the whole list', 'ok', () => ({}))],
		invalid: [invalid('a limit of zero', 'limit', () => ({ limit: 0 }))],
		refused: { none: 'a list has nothing to refuse its GM, only the table is turned away' },
		table: [table('the list is not the table’s', 'forbidden', () => ({}))]
	},
	thin_entries: {
		ok: [gm('the whole list', 'ok', () => ({}))],
		invalid: [invalid('a limit of zero', 'limit', () => ({ limit: 0 }))],
		refused: { none: 'a list has nothing to refuse its GM, only the table is turned away' },
		table: [table('the list is not the table’s', 'forbidden', () => ({}))]
	},
	propose_entry: {
		ok: [
			{
				...gm('a new entry, and the same call again', 'ok', (w) => ({
					name: 'The Sable Winter',
					kind: 'event',
					aliases: ['The Long Frost'],
					body: 'The winter after which Aldric Vane was dismissed.',
					summary: 'A new event the Watch sentence refers to.',
					evidence: entryEvidence(w.e.aldric, ALDRIC_SENTENCE)
				})),
				twice: true
			}
		],
		invalid: [
			invalid('no evidence', 'evidence', () => ({
				name: 'The Sable Winter',
				kind: 'event',
				body: 'A winter.',
				summary: 'A new event.'
			}))
		],
		refused: [
			gm('a name an entry already has', 'invalid_input', (w) => ({
				name: 'Valdoria',
				kind: 'place',
				body: 'A city.',
				summary: 'Again.',
				evidence: entryEvidence(w.e.valdoria, VALDORIA_SENTENCE)
			})),
			gm('a quote that is not in the text', 'invalid_input', (w) => ({
				name: 'The Sable Winter',
				kind: 'event',
				body: 'A winter.',
				summary: 'A new event.',
				evidence: entryEvidence(w.e.aldric, 'Aldric Vane was fired from the Harbour Watch.')
			}))
		],
		table: [
			table('a new entry, as somebody who is not the GM', 'ok', (w) => ({
				name: 'The Sable Winter',
				kind: 'event',
				body: 'The winter after which Aldric Vane was dismissed.',
				summary: 'A new event the Watch sentence refers to.',
				evidence: entryEvidence(w.e.watch, WATCH_SENTENCE)
			})),
			table('evidence from an entry the table cannot read', 'invalid_input', (w) => ({
				name: 'The Sable Winter',
				kind: 'event',
				body: 'A winter.',
				summary: 'A new event.',
				evidence: entryEvidence(w.e.vault, 'The hidden vault holds the Concord crown.')
			}))
		]
	},
	propose_edit: {
		ok: [
			{
				...gm('a replacement, and the same call again', 'ok', (w) => ({
					entry: w.e.valdoria,
					changes: [
						{
							type: 'replace',
							find: 'a port city on the Sable Strait',
							replaceWith: 'a free port on the Sable Strait'
						}
					],
					summary: 'The city is free.',
					evidence: entryEvidence(w.e.valdoria, VALDORIA_SENTENCE)
				})),
				twice: true
			}
		],
		invalid: [
			invalid('no changes', 'changes', (w) => ({
				entry: w.e.valdoria,
				changes: [],
				summary: 'Nothing.',
				evidence: entryEvidence(w.e.valdoria, VALDORIA_SENTENCE)
			}))
		],
		refused: [
			gm('an entry that does not exist', 'not_found', (w) => ({
				entry: 'no-such-entry',
				changes: [{ type: 'append', text: 'More.' }],
				summary: 'More.',
				evidence: entryEvidence(w.e.valdoria, VALDORIA_SENTENCE)
			})),
			gm('a passage that is not in the entry', 'invalid_input', (w) => ({
				entry: w.e.valdoria,
				changes: [{ type: 'replace', find: 'a landlocked town', replaceWith: 'a free port' }],
				summary: 'The city is free.',
				evidence: entryEvidence(w.e.valdoria, VALDORIA_SENTENCE)
			}))
		],
		table: [
			table('an edit to a discovered entry', 'ok', (w) => ({
				entry: w.e.valdoria,
				changes: [{ type: 'append', text: 'Its quays are busy.' }],
				summary: 'The quays.',
				evidence: entryEvidence(w.e.valdoria, VALDORIA_SENTENCE)
			})),
			table('a GM-only entry answers like a missing one', 'not_found', (w) => ({
				entry: w.e.vault,
				changes: [{ type: 'append', text: 'More.' }],
				summary: 'More.',
				evidence: entryEvidence(w.e.valdoria, VALDORIA_SENTENCE)
			}))
		]
	},
	propose_claim: {
		ok: [
			{
				...gm('a value claim, and the same call again', 'ok', (w) => ({
					subject: w.e.valdoria,
					predicate: 'statement',
					object: { kind: 'literal', value: 'a free port', lang: 'en' },
					validFrom: 2,
					summary: 'The city is free.',
					evidence: entryEvidence(w.e.valdoria, VALDORIA_SENTENCE)
				})),
				twice: true
			},
			gm('a claim between two entries', 'ok', (w) => ({
				subject: w.e.watch,
				predicate: 'located_in',
				object: { kind: 'entry', entry: w.e.cairn },
				summary: 'The Watch has a post at Cairnmouth.',
				evidence: entryEvidence(w.e.watch, WATCH_SENTENCE)
			}))
		],
		invalid: [
			invalid('no evidence', 'evidence', (w) => ({
				subject: w.e.valdoria,
				predicate: 'statement',
				object: { kind: 'literal', value: 'a free port' },
				summary: 'The city is free.'
			}))
		],
		refused: [
			gm('a subject that does not exist', 'not_found', (w) => ({
				subject: 'no-such-entry',
				predicate: 'statement',
				object: { kind: 'literal', value: 'a free port' },
				summary: 'The city is free.',
				evidence: entryEvidence(w.e.valdoria, VALDORIA_SENTENCE)
			})),
			gm('a predicate the world does not have', 'invalid_input', (w) => ({
				subject: w.e.valdoria,
				predicate: 'is_taller_than',
				object: { kind: 'literal', value: 'a free port' },
				summary: 'The city is free.',
				evidence: entryEvidence(w.e.valdoria, VALDORIA_SENTENCE)
			}))
		],
		table: [
			table('a claim about a discovered entry', 'ok', (w) => ({
				subject: w.e.valdoria,
				predicate: 'statement',
				object: { kind: 'literal', value: 'a free port', lang: 'en' },
				summary: 'The city is free.',
				evidence: entryEvidence(w.e.valdoria, VALDORIA_SENTENCE)
			})),
			table('a GM-only subject answers like a missing one', 'not_found', (w) => ({
				subject: w.e.vault,
				predicate: 'statement',
				object: { kind: 'literal', value: 'a crown' },
				summary: 'The crown.',
				evidence: entryEvidence(w.e.valdoria, VALDORIA_SENTENCE)
			}))
		]
	}
};
