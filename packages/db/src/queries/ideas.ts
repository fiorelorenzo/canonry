/**
 * LOR-2278: what the Loremaster offers beside a new entry it drafted from the world: a flaw, a
 * want, a look. Each is openly new, waits on the draft's card and goes into the draft only when
 * the GM takes it, by itself. Nothing here writes canon: the draft still waits for its accept,
 * and what it then writes is the Loremaster's (guardrails 1 and 2).
 */
import { inSecret } from '@canonry/lang';
import { and, eq } from 'drizzle-orm';
import type { Db } from '../client.js';
import { proposal } from '../schema/proposal.js';
import {
	gmEdits,
	ProposalAlreadyDecidedError,
	ProposalNotFoundError,
	readEntityCreatePatch
} from './proposals.js';

export const IDEA_ASPECTS = [
	'flaw',
	'want',
	'looks',
	'senses',
	'passers',
	'secret',
	'enemy',
	'symbol',
	'price',
	'witness',
	'trace'
] as const;
export type IdeaAspect = (typeof IDEA_ASPECTS)[number];

const OFFERS: Record<string, readonly IdeaAspect[]> = {
	character: ['flaw', 'want', 'looks'],
	place: ['senses', 'passers', 'secret'],
	faction: ['want', 'enemy', 'symbol'],
	item: ['looks', 'price'],
	event: ['witness', 'trace']
};

/** What is offered under a draft of a shipped root kind: what that kind of thing is played by. */
export const ideaOffers = (rootKind: string): readonly IdeaAspect[] =>
	OFFERS[rootKind] ?? ['looks', 'secret'];

export interface DraftIdea {
	aspect: IdeaAspect;
	text: string;
	taken: boolean;
}

export const draftIdeas = (patch: unknown): DraftIdea[] =>
	(patch as { ideas?: DraftIdea[] } | null)?.ideas ?? [];

type Change = (patch: Record<string, unknown>) => Record<string, unknown>;

async function changeDraft(
	db: Db,
	input: { universeId: string; proposalId: string },
	change: Change
): Promise<unknown> {
	return db.transaction(async (tx) => {
		const [existing] = await tx
			.select()
			.from(proposal)
			.where(and(eq(proposal.id, input.proposalId), eq(proposal.universeId, input.universeId)))
			.for('update')
			.limit(1);
		if (!existing || existing.kind !== 'draft_entity') {
			throw new ProposalNotFoundError(input.proposalId);
		}
		if (existing.outcome !== 'pending') {
			throw new ProposalAlreadyDecidedError(input.proposalId, existing.outcome);
		}
		const patch = change(existing.patch as Record<string, unknown>);
		await tx.update(proposal).set({ patch }).where(eq(proposal.id, existing.id));
		return patch;
	});
}

/** Puts an idea on the card. One per aspect: a second of the same is dropped. */
export const addDraftIdea = (
	db: Db,
	input: { universeId: string; proposalId: string; aspect: IdeaAspect; text: string }
) =>
	changeDraft(db, input, (patch) => {
		const ideas = draftIdeas(patch);
		if (ideas.some((idea) => idea.aspect === input.aspect)) return patch;
		return {
			...patch,
			ideas: [...ideas, { aspect: input.aspect, text: input.text, taken: false }]
		};
	});

/** The GM takes one idea: its sentences join the draft, and the card's version moves, so an
 * accept of the card as it was is refused. */
export const takeDraftIdea = (
	db: Db,
	input: { universeId: string; proposalId: string; aspect: IdeaAspect }
) =>
	changeDraft(db, input, (patch) => {
		const ideas = draftIdeas(patch);
		const idea = ideas.find((one) => one.aspect === input.aspect && !one.taken);
		if (!idea) return patch;
		const { body } = readEntityCreatePatch(patch);
		return {
			...patch,
			// A secret is stored as one: the players are never shown it (guardrail 6).
			body: `${(body ?? '').trimEnd()}\n\n${idea.aspect === 'secret' ? inSecret(idea.text) : idea.text}`,
			ideas: ideas.map((one) => (one === idea ? { ...one, taken: true } : one)),
			edits: gmEdits({ patch }) + 1
		};
	});
