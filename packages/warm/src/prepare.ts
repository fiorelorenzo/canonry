/**
 * SPEC.md §8.1: what is prepared ahead of play, for one request. Text only: a two-line brief of
 * the declared place and of who is near it, and one character drafted for the place. Each
 * candidate goes through `regenerate` (./store.js), which is where "unchanged costs nothing" and
 * the budget's ceiling live.
 *
 * Nothing is prepared that the table could not show: an entry that holds something for the GM
 * alone gets no brief (LOR-1795), and neither does an empty one, which there is nothing to say
 * about.
 */
import {
	latestArtifacts,
	offScreenClaimIds,
	offScreenEntries,
	pinnedNeighbors,
	preparationEnabled,
	runningTableSession,
	lastPlayedPlace,
	usedBriefSubjects,
	waitingPreparedDraft,
	type Db,
	type PreparationReason
} from '@canonry/db';
import { entity, universe } from '@canonry/db/schema';
import type { Locale } from '@canonry/lang';
import { and, eq, inArray } from 'drizzle-orm';
import type { WarmBudgetPort } from './budget.js';
import { contentLanguageForSubject } from './language.js';
import { currentWarmRadius } from './radius.js';
import { NPC_DRAFT_RATIONALE } from './speech.js';
import { regenerate, type WarmCandidate, type WarmGenerator } from './store.js';

/** A hub can be tied to a hundred entries: these are the most one request briefs, by distance. */
export const PREPARE_NEAR_LIMIT = 8;
export const PREPARE_FAR_LIMIT = 4;
const REFRESH_LIMIT = 8;
/** Calls in a row that failed before the rest of a request is dropped. */
const FAILURE_LIMIT = 2;

export interface PrepareInput {
	universeId: string;
	reason: PreparationReason;
	/** The declared place, or for `save` the entry just saved. */
	entityId: string;
	/** The language the GM reads. */
	locale: Locale;
	/** The `cheap` model, and each price the caller read from `operation_price`. */
	modelId: string;
	provider: string;
	briefCredits: number;
	draftCredits: number;
	onError: (error: unknown) => void;
}

export interface PrepareResult {
	generated: number;
	/** The request broke off after calls failing in a row: the queue gives the world a rest
	 * before asking again. One call that fails is no reason to. */
	brokeOff: boolean;
}

/** The world's AI switch and its owner's preparation switch, both read before every call, so
 * turning either off stops a request under way. */
async function allowed(db: Db, universeId: string): Promise<boolean> {
	const [world] = await db
		.select({ aiEnabled: universe.aiEnabled })
		.from(universe)
		.where(eq(universe.id, universeId));
	return !!world?.aiEnabled && (await preparationEnabled(db, universeId));
}

/** The entries this request wants briefed, nearest first. */
async function subjectsFor(db: Db, input: PrepareInput): Promise<string[]> {
	const atSession = await runningTableSession(db, input.universeId);
	const without = await offScreenClaimIds(db, input.universeId);
	const around = async (placeId: string, hops: number) =>
		pinnedNeighbors(db, placeId, { hops, atSession, without });

	if (input.reason === 'save') {
		const place = await lastPlayedPlace(db, input.universeId);
		if (!place) return [];
		if (place === input.entityId) return [input.entityId];
		const { radius } = await currentWarmRadius(db, input.universeId);
		const near = await around(place, radius);
		return near.some((pin) => pin.entity.id === input.entityId) ? [input.entityId] : [];
	}

	// Opening the table is the safety net: the place and what is one step from it. Declaring a
	// place, and the night, reach as far as the governor allows.
	const radius =
		input.reason === 'open' ? 1 : (await currentWarmRadius(db, input.universeId)).radius;
	const ring = await around(input.entityId, radius);
	const near = ring.filter((pin) => pin.hopDistance === 1).slice(0, PREPARE_NEAR_LIMIT);
	const far = ring.filter((pin) => pin.hopDistance === 2).slice(0, PREPARE_FAR_LIMIT);
	const subjects = [input.entityId, ...[...near, ...far].map((pin) => pin.entity.id)];
	if (input.reason === 'night') {
		subjects.push(...(await usedBriefSubjects(db, input.universeId, REFRESH_LIMIT)));
	}
	return [...new Set(subjects)];
}

export async function prepare(
	db: Db,
	input: PrepareInput,
	generator: WarmGenerator,
	budget: WarmBudgetPort
): Promise<PrepareResult> {
	if (!(await allowed(db, input.universeId))) return { generated: 0, brokeOff: false };

	const subjects = await subjectsFor(db, input);
	if (subjects.length === 0) return { generated: 0, brokeOff: false };

	const rows = await db
		.select({ id: entity.id, language: entity.language, body: entity.body })
		.from(entity)
		.where(and(eq(entity.universeId, input.universeId), inArray(entity.id, subjects)));
	const byId = new Map(rows.map((row) => [row.id, row]));
	const { held } = await offScreenEntries(
		db,
		subjects,
		await offScreenClaimIds(db, input.universeId)
	);
	const shown = (id: string) => !held.has(id) && !!byId.get(id)?.body.trim();

	const previous = await latestArtifacts(db, {
		universeId: input.universeId,
		kind: 'brief',
		subjectEntityIds: subjects
	});
	// Nobody read the last one: a save or the night does not pay for another (SPEC §14). The GM
	// being there (declare, open) does.
	const unread = (id: string) =>
		(input.reason === 'save' || input.reason === 'night') && previous.get(id)?.consumedCount === 0;

	const base = {
		universeId: input.universeId,
		modelId: input.modelId,
		provider: input.provider,
		locale: input.locale
	};
	const candidates: WarmCandidate[] = subjects
		.filter((id) => shown(id) && !unread(id))
		.map((id) => ({
			...base,
			kind: 'brief',
			subjectEntityId: id,
			sourceEntityIds: [id],
			promptVersion: `prepare-brief-1#lang-${input.locale}`,
			credits: input.briefCredits
		}));

	// One character for the place, and no other while one waits for the GM's decision.
	const place = input.entityId;
	if (
		(input.reason === 'declare' || input.reason === 'night') &&
		shown(place) &&
		!(await waitingPreparedDraft(db, input.universeId, place))
	) {
		const contentLanguage = contentLanguageForSubject(byId.get(place)!);
		// After the briefs a GM reads first: the place's own comes before it.
		candidates.splice(1, 0, {
			...base,
			kind: 'npc_draft',
			subjectEntityId: place,
			sourceEntityIds: [place],
			promptVersion: `prepare-npc-1#lang-${input.locale}-${contentLanguage}`,
			credits: input.draftCredits,
			rationale: NPC_DRAFT_RATIONALE[input.locale],
			contentLanguage
		});
	}

	let generated = 0;
	let failed = 0;
	let brokeOff = false;
	for (const candidate of candidates) {
		if (!(await allowed(db, input.universeId))) break;
		try {
			const result = await regenerate(db, candidate, generator, budget);
			if (result.status === 'generated') generated += 1;
			failed = 0;
		} catch (error) {
			input.onError(error);
			if (++failed >= FAILURE_LIMIT) {
				brokeOff = true;
				break;
			}
		}
	}
	return { generated, brokeOff };
}
