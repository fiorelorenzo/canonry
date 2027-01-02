/**
 * Issue #345: the client half of reviewing a proposal where it was born. One module so the
 * entry page, the Ask route and the Loremaster panel all talk to
 * `/w/<universe>/review/<proposalId>` the same way, rather than each growing its own fetch
 * with its own error handling and its own idea of what the endpoint returns.
 *
 * Every call names exactly one proposal, because the endpoint's URL carries exactly one
 * (guardrail 1: see the route's own comment). There is deliberately no `decideMany` here,
 * and adding one would mean adding a route that accepts a list, which is the thing this
 * shape exists to make impossible to reach for.
 */
import { z } from 'zod';
import type { DiffCandidateNotAdmittedView } from '#lib/components/proposals/ProposalDiffCard.svelte';
import type { ProseDiff } from '#lib/components/proposals/proseDiff.ts';
import type { DecisionCardData } from '#lib/server/decision-card.ts';

export type InlineDecision =
	| 'accept'
	/** The other accept of a change to a deleted entry's mentions (LOR-1319). */
	| 'removeSentences'
	| 'widenAndAccept'
	| 'reject'
	| 'reason'
	| 'undo'
	| 'readingWrong'
	| 'drop'
	/** A passage kept under the secrets is written in the open (LOR-1979). */
	| 'openKept'
	| 'keepPlot'
	| 'showPlot'
	/** A new entry is one the import already knows under another name (LOR-2002). */
	| 'sameAs'
	/** The GM rewrites what a waiting card would write (LOR-2258). */
	| 'edit'
	| 'idea'
	| 'takeIdea';

export class InlineReviewError extends Error {
	constructor(
		message: string,
		/** LOR-1689: set when the accept was refused because the entry has moved on: what it says
		 * now, for the card to show. */
		readonly movedOn: { currentText: string } | null = null,
		/** Issue #628: set when the predicate refused this pair of ends, with what widening it
		 * would take. */
		readonly notAdmitted: DiffCandidateNotAdmittedView | null = null,
		/** LOR-2006: the card changed since it was shown, and has to be read again. */
		readonly cardChanged = false
	) {
		super(message);
		this.name = 'InlineReviewError';
	}
}

/** SvelteKit's `error()` answers with `{ message }`, which is the only field this layer
 * shows. A server's own failure, or anything else (a proxy's HTML), has no message in the
 * reader's language: the message is empty, and the surface says its own. */
const failureSchema = z.object({
	message: z.string().min(1),
	movedOn: z.object({ currentText: z.string() }).optional(),
	notAdmitted: z.unknown().optional(),
	cardChanged: z.boolean().optional()
});

async function failure(response: Response): Promise<InlineReviewError> {
	const parsed = failureSchema.safeParse(await response.json().catch(() => null));
	return parsed.success && response.status < 500
		? new InlineReviewError(
				parsed.data.message,
				parsed.data.movedOn ?? null,
				(parsed.data.notAdmitted as DiffCandidateNotAdmittedView | undefined) ?? null,
				parsed.data.cardChanged ?? false
			)
		: new InlineReviewError('');
}

function reviewUrl(universeSlug: string, proposalId: string): string {
	return `/w/${encodeURIComponent(universeSlug)}/review/${encodeURIComponent(proposalId)}`;
}

/** The card of one proposal. The shape is the server's own (`#lib/server/decision-card.ts`),
 * serialised straight out of this app, so it is not validated a second time. */
export async function fetchCard(
	universeSlug: string,
	proposalId: string
): Promise<DecisionCardData> {
	const response = await fetch(reviewUrl(universeSlug, proposalId), {
		headers: { accept: 'application/json' }
	});
	if (!response.ok) throw await failure(response);
	return (await response.json()) as DecisionCardData;
}

/** A link an accepted link type queued, by the ends that say which of its links it is. */
export interface QueuedLink {
	id: string;
	fromEnd: string | null;
	toEnd: string | null;
}

/** Answers with what became of the proposal, where the server says, with what an accept did not
 * write that the card had (LOR-2078), with the links a rejection took down and with the links an
 * accepted link type queued. */
export async function decideProposal(
	universeSlug: string,
	proposalId: string,
	action: InlineDecision,
	extra: {
		reason?: string;
		claimId?: string;
		/** What an `undo` takes back, an accept when not said. */
		undoing?: 'accepted' | 'rejected' | 'superseded' | 'readingWrong';
		onlyYou?: boolean;
		sameAsId?: string;
		/** The card's pictures the GM unticked (LOR-2259). */
		leftPictures?: string[];
		version?: number;
	} = {}
): Promise<{
	outcome?: string;
	notice?: string;
	dropped?: string[];
	queued?: QueuedLink[];
	/** What one drop took off, each brought back by its own undo. */
	ids?: string[];
}> {
	const response = await post(universeSlug, proposalId, action, extra);
	return await response.json();
}

/** Writes the GM's words into a waiting card and answers the card as it now reads. */
export async function editProposal(
	universeSlug: string,
	proposalId: string,
	edit: { name?: string; type?: string; body: string; version?: number }
): Promise<DecisionCardData> {
	const response = await post(universeSlug, proposalId, 'edit', edit);
	return (await response.json()) as DecisionCardData;
}

async function post(
	universeSlug: string,
	proposalId: string,
	action: InlineDecision,
	extra: object = {}
): Promise<Response> {
	const response = await fetch(reviewUrl(universeSlug, proposalId), {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ action, ...extra })
	});
	if (!response.ok) throw await failure(response);
	return response;
}

/** Asks for one of the offers under a draft, or takes what it wrote into the draft. */
export async function draftIdea(
	universeSlug: string,
	proposalId: string,
	action: 'idea' | 'takeIdea',
	aspect: string
): Promise<void> {
	await post(universeSlug, proposalId, action, { aspect });
}

/** Writes the kept passages of one pending proposal in the open and answers its new diff. */
export async function openKeptPassages(
	universeSlug: string,
	proposalId: string
): Promise<ProseDiff> {
	const response = await post(universeSlug, proposalId, 'openKept');
	return ((await response.json()) as { diff: ProseDiff }).diff;
}

/** What a pending card's text reads once its marked sentences are settled. */
export interface SettledMarks {
	diff: ProseDiff;
	marks: { hidden: string[]; shown: string[] };
}

/** Keeps a pending card's marked sentences from players, or opens them to players. */
export async function settlePlotMarks(
	universeSlug: string,
	proposalId: string,
	choice: 'keep' | 'show',
	version: number
): Promise<SettledMarks> {
	const action = choice === 'keep' ? 'keepPlot' : 'showPlot';
	const response = await post(universeSlug, proposalId, action, { version });
	return (await response.json()) as SettledMarks;
}
