/**
 * One turn of a conversation with the Loremaster, live or read back from the record, and the
 * plain functions on it. The same turn is drawn in the pane beside a page and on the Ask
 * page, so both shapes a source arrives in end up as one here.
 */
import { stripMentionSyntax } from '#lib/markdown.ts';
import type { AskRowView, AskSourceView } from './history.ts';
import type {
	AskDetailLevel,
	AskDone,
	AskHistoryTurn,
	AskProposalEvent,
	AskProposalFailure,
	AskSource
} from './stream.ts';

/** A sentence an answer was written from and where it opens (guardrail 3). */
export interface SourceRef {
	key: string;
	statement: string;
	/** `null` when the entry it came from has been deleted since. */
	name: string | null;
	/** Set for the universe's own entries. */
	slug: string | null;
	/** Set for a page of an indexed source, with who it is credited to. */
	url: string | null;
	credit: string | null;
	/** Set for one of the GM's rules pages. `id` is null once the page is deleted. */
	rulesPage: { id: string | null } | null;
}

export interface Turn {
	id: string;
	question: string;
	detailLevel: AskDetailLevel;
	asking: boolean;
	answer: string;
	/** As the stream sent them, for the record that keeps the turn. */
	sources: AskSource[];
	/** Read back from the record instead, for a turn taken up again. */
	record: SourceRef[] | null;
	/** #346: whether the `sources` event has arrived, which is the only thing that tells an
	 * empty list apart from a list not sent yet. */
	sourcesSeen: boolean;
	proposals: AskProposalEvent[];
	proposalFailures: AskProposalFailure[];
	/** Why there is no answer, or why it stopped part way. */
	failure: { reason: 'credits' | 'failed'; message: string } | null;
	generated: boolean | null;
	/** #678: what the turn could not finish, or `null` when it finished. */
	loss: AskDone['loss'];
	/** Said under a turn whose answer the server could not keep. */
	keepError: string | null;
}

export function newTurn(id: string, question: string, detailLevel: AskDetailLevel): Turn {
	return {
		id,
		question,
		detailLevel,
		asking: true,
		answer: '',
		sources: [],
		record: null,
		sourcesSeen: false,
		proposals: [],
		proposalFailures: [],
		failure: null,
		generated: null,
		loss: null,
		keepError: null
	};
}

export function turnFromKept(row: AskRowView): Turn {
	return {
		...newTurn(row.id, row.question, 'normal'),
		asking: false,
		answer: row.answer,
		record: row.sources.map(keptSource),
		sourcesSeen: true,
		generated: row.generated,
		loss: row.loss
	};
}

/** Where an outside page is from and under what licence, the licence once: an attribution often
 * names it already. */
function creditOf(attribution: string | null, licence: string | null): string {
	const named = licence !== null && attribution?.includes(licence);
	return [attribution, named ? null : licence].filter(Boolean).join(', ');
}

function rulesRef(key: string, id: string | null, title: string, statement: string): SourceRef {
	return {
		key,
		statement,
		name: title,
		slug: null,
		url: null,
		credit: null,
		rulesPage: { id }
	};
}

export function liveSource(source: AskSource, index: number): SourceRef {
	const statement = stripMentionSyntax(source.statement);
	if (source.kind === 'rules_page') {
		return rulesRef(`${source.pageId}-${index}`, source.pageId, source.pageTitle, statement);
	}
	return source.kind === 'own_canon'
		? {
				key: `${source.entityId}-${index}`,
				statement,
				name: source.entityName,
				slug: source.entitySlug,
				url: null,
				credit: null,
				rulesPage: null
			}
		: {
				key: `${source.url}-${index}`,
				statement,
				name: source.pageTitle,
				slug: null,
				url: source.url,
				credit: creditOf(source.attribution, source.licence),
				rulesPage: null
			};
}

export function keptSource(source: AskSourceView, index: number): SourceRef {
	const statement = stripMentionSyntax(source.statement);
	if (source.kind === 'rules_page') {
		return rulesRef(`rules-${index}`, source.pageId, source.pageTitle, statement);
	}
	return source.kind === 'own_canon'
		? {
				key: `${source.entity?.slug ?? 'gone'}-${index}`,
				statement,
				name: source.entity?.name ?? null,
				slug: source.entity?.slug ?? null,
				url: null,
				credit: null,
				rulesPage: null
			}
		: {
				key: `${source.url}-${index}`,
				statement,
				name: source.pageTitle,
				slug: null,
				url: source.url,
				credit: creditOf(source.attribution, source.licence),
				rulesPage: null
			};
}

/** #380: oldest first and at most six lines, question and answer. A turn that failed adds
 * only its question: there is no answer worth repeating back. */
export function buildHistory(
	turns: readonly { question: string; answer: string }[]
): AskHistoryTurn[] {
	const entries: AskHistoryTurn[] = [];
	for (const turn of turns) {
		entries.push({ role: 'gm', text: turn.question });
		if (turn.answer.length > 0) entries.push({ role: 'loremaster', text: turn.answer });
	}
	return entries.slice(-6);
}

/** What one turn proposed that no turn above it had, and what it asked for again. */
export interface TurnCards {
	fresh: AskProposalEvent[];
	again: AskProposalEvent[];
}

/** A proposal asked for again in a later turn is the one already filed: its one card stays where
 * it first appeared, so no proposal is decided in two places. */
export function cardsByTurn(
	turns: readonly Pick<Turn, 'id' | 'proposals'>[]
): Map<string, TurnCards> {
	const shown = new Set<string>();
	return new Map(
		turns.map((turn) => {
			const cards: TurnCards = { fresh: [], again: [] };
			for (const proposal of turn.proposals) {
				cards[shown.has(proposal.proposalId) ? 'again' : 'fresh'].push(proposal);
				shown.add(proposal.proposalId);
			}
			return [turn.id, cards];
		})
	);
}

/** The cards under an answer with one decision written into them: the decision component lays
 * the cards it is given over its own, so a card left as first read would turn undecided. */
export function withOutcome<Card extends { id: string; outcome: string }>(
	cards: readonly Card[],
	action: 'accept' | 'reject' | 'undo',
	id: string
): Card[] {
	const outcome = action === 'undo' ? 'pending' : `${action}ed`;
	return cards.map((card) => (card.id === id ? { ...card, outcome } : card));
}
