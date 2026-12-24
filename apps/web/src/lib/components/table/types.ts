/**
 * Shared shapes between the table subtree's server loads/routes and its components,
 * mirroring `#lib/components/shell/types.ts`'s own reason for existing: a component
 * should not reach into a route file's exports for a type, and a server load should not
 * duplicate what the component that renders it already declares.
 */
import type { EntitySearchHit } from '@canonry/db';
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
	/** GM-only: the row is its name and its mark. */
	onlyYou: boolean;
	/** What waits on this entry: `loremaster` when a model wrote any of it (amber, RD3), else
	 * `gm` when a note of the GM's waits, else `rules` for two sentences a rule found that do
	 * not add up, `null` when there is nothing. */
	pending: 'loremaster' | 'gm' | 'rules' | null;
}

export interface TableContext {
	id: string;
	placeEntityId: string | null;
	placeName: string | null;
	sessionEntityId: string | null;
	sessionName: string | null;
	placeSlug: string | null;
	placeOnlyYou: boolean;
	sessionOnlyYou: boolean;
	placeRevealed: boolean;
	placePartial: boolean;
	moment: string;
	situation: string;
	startedAt: string;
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

export interface ProposalSummary {
	proposalId: string;
	kind?: ProposalKind;
	rationale?: string;
	targetEntityId?: string;
	targetName?: string;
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
