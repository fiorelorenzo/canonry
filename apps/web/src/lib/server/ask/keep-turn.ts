/**
 * LOR-1985: the one writer of an Ask turn's record, called by the route before it says the
 * answer is done. The page asks for nothing: leaving at any moment after the question changes
 * neither what is charged nor what is kept.
 */
import { ModelNotConfiguredError, resolveModel } from '@canonry/ai';
import type { AskDetailLevel, AskResult } from '@canonry/copilot';
import {
	keepAnswer,
	KeptConversationGoneError,
	type Db,
	type KeepAnswerSourceInput
} from '@canonry/db';
import { rulesPageUrl } from '@canonry/lang';
import type { Locale } from '#lib/i18n/index.ts';

export interface AskedTurn {
	universe: { id: string; aiEnabled: boolean };
	userId: string;
	question: string;
	detailLevel: AskDetailLevel;
	locale: Locale;
	/** A path inside this app, validated by the route. */
	askedFromPath: string;
	conversationId: string;
	/** The conversation already had kept turns when the question was asked. */
	followUp: boolean;
}

/** Guardrail 5: which model the answer is recorded as written by. Null on both for the
 * reading-only answer, with generation off, which quotes the GM's own sentences back. */
async function writtenBy(
	conn: Db,
	generated: boolean
): Promise<{ provider: string | null; modelId: string | null }> {
	if (generated) {
		try {
			const model = await resolveModel(conn, 'premium');
			return { provider: model.provider, modelId: model.modelId };
		} catch (err) {
			if (!(err instanceof ModelNotConfiguredError)) throw err;
		}
	}
	return { provider: null, modelId: null };
}

/** A citation is stored as a reference and the one sentence the answer was grounded on. */
function citation(source: AskResult['sources'][number]): KeepAnswerSourceInput {
	// LOR-2090: a rules page is kept as a source page under its own url, which the record reads
	// back as a rules page.
	if (source.kind === 'rules_page') {
		return {
			kind: 'indexed',
			dataSourceId: null,
			pageTitle: source.pageTitle,
			url: rulesPageUrl(source.pageId),
			statement: source.statement
		};
	}
	return source.kind === 'own_canon'
		? { kind: 'own_canon', entityId: source.entityId, statement: source.statement }
		: {
				kind: 'indexed',
				dataSourceId: source.dataSourceId,
				pageTitle: source.pageTitle,
				url: source.url,
				statement: source.statement
			};
}

/** Keeps one settled turn and answers the id of its record. Null when there is nothing to
 * keep (no words came), when the GM deleted the conversation while it was being answered, or
 * when the write failed, which is logged: the answer is still theirs to read. */
export async function keepTurn(
	conn: Db,
	turn: AskedTurn,
	result: Pick<AskResult, 'answer' | 'sources' | 'generated' | 'loss'>
): Promise<string | null> {
	if (result.answer.trim().length === 0) return null;
	try {
		const row = await keepAnswer(conn, {
			universeId: turn.universe.id,
			keptBy: turn.userId,
			question: turn.question,
			answer: result.answer,
			detailLevel: turn.detailLevel,
			locale: turn.locale,
			askedFromPath: turn.askedFromPath,
			conversationId: turn.conversationId,
			followUp: turn.followUp,
			...(await writtenBy(conn, result.generated)),
			// "Nothing was lost" is a claim of its own, not the same as not knowing.
			loss: result.loss ?? { truncated: false, lostProposals: 0 },
			sources: result.sources.map(citation)
		});
		return row.id;
	} catch (err) {
		if (!(err instanceof KeptConversationGoneError)) console.error('keeping an answer failed', err);
		return null;
	}
}
