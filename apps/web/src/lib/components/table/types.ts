/**
 * Shared shapes between the table subtree's server loads and routes and its components: a
 * component does not reach into a route file for a type.
 */

/** One thing the canon says about an entry: a link to another entry, or a fact. `read` was read
 * from a sentence by the machine, `derived` by a rule (guardrail 2, RD3). */
export type PinKnowledge = { key: string; label: string; read: boolean; derived: boolean } & (
	| { kind: 'link'; direction: 'from' | 'to'; other: string; slug: string }
	| { kind: 'fact'; value: string }
);

/** The character drafted ahead for the declared place, waiting for the GM (LOR-2014). */
export interface PreparedDraft {
	proposalId: string;
	name: string;
	body: string;
	/** The sentence of the place's entry it stands on. */
	quote: string;
}

/** A draft asked of the Loremaster tonight, read at the desk and decided in the queue (RD8). */
export interface TableDraft {
	key: string;
	draft: { name: string; body: string; place: string };
	/** No model ran: an empty card from a template. */
	scaffold: boolean;
}

/** A row of the search by meaning: an entry of the world, or a page of an imported source. */
export type FastLaneHit =
	| {
			id: string;
			slug: string;
			name: string;
			type: string;
			matchedAlias: null;
			matchedAliasLanguage: null;
			onlyYou: boolean;
			excerpt: string;
			url?: never;
	  }
	| { url: string; title: string; breadcrumb: string; excerpt: string };

/** One of the GM's rules pages found by meaning (LOR-2092). */
export interface RulesHit {
	id: string;
	title: string;
}
