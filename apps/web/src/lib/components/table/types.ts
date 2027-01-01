/**
 * Shared shapes between the table subtree's server loads/routes and its components,
 * mirroring `#lib/components/shell/types.ts`'s own reason for existing: a component
 * should not reach into a route file's exports for a type, and a server load should not
 * duplicate what the component that renders it already declares.
 */
import type { EntitySearchHit } from '@canonry/db';
import type { MentionTarget } from '@canonry/lang';
import type { EntityKindKey, ProposalKind } from '@canonry/db/schema';

/** #529: an artifact that exists, fresh or stale, always carries its text; `missing` is the
 * one case with nothing to show yet. Shared between a pin's own brief and the declared
 * place's own brief (`table/_server/pin-cards.ts`'s `briefStatusFrom`). */
export type BriefStatus =
	| { status: 'ready'; text: string | null; stale: boolean }
	| { status: 'missing' }
	/** LOR-1795: whatever there is may repeat a secret, so this screen says nothing. */
	| { status: 'withheld' };

/** One thing the canon says about an entry at the table: a link to another entry, or a fact.
 * `read` was read from a sentence by the machine, `derived` by a rule (guardrail 2, RD3). */
export type PinKnowledge = { key: string; label: string; read: boolean; derived: boolean } & (
	| { kind: 'link'; direction: 'from' | 'to'; other: string; slug: string }
	| { kind: 'fact'; value: string }
);

export interface PinCard {
	entityId: string;
	name: string;
	type: EntityKindKey;
	slug: string;
	hopDistance: number;
	/** Read from this pin's side (`PinnedNeighbor.via`); the component words it, so an SSE
	 * event never carries one locale's shipped wording into another. */
	via: {
		key: string;
		direction: 'from' | 'to';
		label: string;
		entityName: string;
		read: boolean;
	} | null;
	warm: BriefStatus;
	/** Its links and facts as they hold at the declared session. */
	knows: PinKnowledge[];
	/** The players already know this entry. */
	revealed: boolean;
	/** They know only part of it, so revealing it asks first. */
	partial: boolean;
	/** Other names of it a reveal from here would keep back (LOR-2263). */
	namesHeld: number;
	/** LOR-2085: sentences a reveal would show that may give the plot away. */
	plot: string[];
	/** GM-only: the row is its name and its mark. */
	onlyYou: boolean;
	/** What waits on this entry: `loremaster` when a model wrote any of it (amber, RD3), else
	 * `gm` when a note of the GM's waits, else `rules` for two sentences a rule found that do
	 * not add up, `null` when there is nothing. */
	pending: 'loremaster' | 'gm' | 'rules' | null;
}

/** An entry in its table view (LOR-1796): what may be on a screen the players can see. */
export interface TableEntry {
	name: string;
	slug: string;
	type: EntityKindKey;
	language: string | null;
	/** GM-only: named and marked, with no text and no links. */
	onlyYou: boolean;
	/** The text outside every `:::secret` and `:::gmnote` block. */
	body: string;
	mentionTargets: MentionTarget[];
	links: PinKnowledge[];
	coverId: string | null;
}

/** What one press of "Show secrets" adds to a `TableEntry`. */
export interface TableEntrySecrets {
	/** The whole text, fences and all. */
	body: string;
	mentionTargets: MentionTarget[];
	/** The links and facts the view left out. */
	links: PinKnowledge[];
	/** How many blocks of text, links and facts were left out. Only here: the view itself says
	 * nothing about what it keeps. */
	hidden: number;
}

export interface EntityRef {
	id: string;
	name: string;
	slug: string;
	/** GM-only, marked wherever the table names it (LOR-1795). */
	onlyYou?: boolean;
}

/** A session the GM can declare for the table: its place on the timeline is what a claim's
 * interval is read against while the table runs (LOR-1234). */
export interface SessionRef extends EntityRef {
	ordinal: number | null;
}

/** The character drafted ahead for the declared place, waiting for the GM (LOR-2014). */
export interface PreparedDraft {
	proposalId: string;
	name: string;
	body: string;
	/** The sentence of the place's entry it stands on. */
	quote: string;
}

export interface ProposalSummary {
	proposalId: string;
	kind?: ProposalKind;
	rationale?: string;
	targetEntityId?: string;
	targetName?: string;
	/** A note's entry is the GM's alone. */
	targetOnlyYou?: boolean;
	preview?: string;
	/** A stable id, not a display phrase - `+page.svelte`'s own `actionLabel` looks up the
	 * locale-appropriate label (`table.actionLabels`), so the same tap never freezes an
	 * English phrase into an SSE event a different locale later renders. */
	via: 'npc-here' | 'create-child-location' | 'quick-note';
	drafted?: 'model' | 'scaffold';
	unavailableReason?: string | null;
	/** An NPC draft, read at the table and decided in the queue (RD8). */
	draft?: { name: string; body: string; place: string };
}

/** One line of "Arrived now": something of this evening that still waits or stands. The page
 * words it, so no locale's wording travels in it. */
export type Arrival = { key: string } & (
	| { type: 'draft'; draft: NonNullable<ProposalSummary['draft']>; scaffold: boolean }
	| { type: 'note'; name: string; onlyYou: boolean }
	| { type: 'location' }
	/** `older`: the players keep the copy they had, edited since (RD11). */
	| { type: 'reveal'; name: string; older: boolean }
);

/** A row of the search by meaning: an entry of the world, shown as the names' index shows one,
 * or a page of an imported source. */
export type FastLaneHit =
	| (Pick<
			EntitySearchHit,
			| 'id'
			| 'slug'
			| 'name'
			| 'type'
			| 'matchedAlias'
			| 'matchedAliasLanguage'
			| 'excerpt'
			| 'onlyYou'
	  > & { url?: never })
	| { url: string; title: string; breadcrumb: string; excerpt: string };

export type SearchHit = EntitySearchHit | FastLaneHit;

/** One of the GM's rules pages among the table's search results (LOR-2092). */
export interface RulesHit {
	id: string;
	title: string;
}
