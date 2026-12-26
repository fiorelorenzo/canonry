/**
 * LOR-2014 (SPEC.md §8.1): the runner of material prepared ahead of play. Routes only ask
 * (`requestPreparation`); every web process polls `warm_job`, and the database lets one of them at
 * a time prepare a given world, so there is no extra service and no cron on the host. What is
 * prepared, and for how much, is @canonry/warm's `prepare`; here is the model that writes it.
 *
 * Nothing in here reaches a screen as an error: a failure is one line in the log.
 */
import { chargeFor, ModelNotConfiguredError, resolveModel, withUsage } from '@canonry/ai';
import type { ResolvedModel } from '@canonry/ai';
import type { GatewayWrapper, ModelFactory } from '@canonry/copilot';
import {
	claimPreparation,
	enqueuePreparation,
	finishPreparation,
	offScreenClaimIds,
	preparationResting,
	runningTableSession,
	scheduleNightPreparation,
	type Db,
	type WarmJobRow
} from '@canonry/db';
import { entity, universe } from '@canonry/db/schema';
import { splitIntoSentences, stripMentionSyntax, stripSecretsForPlayers } from '@canonry/lang';
import { createDbWarmBudgetPort, prepare, type WarmGenerator } from '@canonry/warm';
import { generateObject, type LanguageModel } from 'ai';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { toLocale, type Locale } from '#lib/i18n/index.ts';
import { publishTableEvent } from '#lib/server/table-stream.ts';
import { knowledgeFor } from '../../../routes/w/[universe]/table/_server/pin-knowledge.ts';
import { buildNpcDraftGenerator } from '../../../routes/w/[universe]/table/_server/warm-generator.ts';
import { DurableJobPoller } from './queue.js';

const LANGUAGE_NAMES: Record<Locale, string> = { en: 'English', it: 'Italian' };
/** What of an entry a model is given: a brief is two lines, and a long entry is not. */
const TEXT_LIMIT = 6_000;
const briefSchema = z.object({ brief: z.string() });

function log(event: string, fields: Record<string, unknown>, error: unknown): void {
	console.error(
		JSON.stringify({
			event,
			...fields,
			message: error instanceof Error ? error.message : String(error)
		})
	);
}

/** Asks for material to be prepared around an entry. Never awaited by the request that asks, and
 * never a reason for it to fail. */
export function requestPreparation(
	db: Db,
	input: Parameters<typeof enqueuePreparation>[1]
): Promise<void> {
	return enqueuePreparation(db, input).catch((error: unknown) =>
		log('preparation_request_failed', { universeId: input.universeId }, error)
	);
}

interface Writing {
	db: Db;
	job: WarmJobRow;
	userId: string;
	locale: Locale;
	resolved: ResolvedModel;
	languageModel: LanguageModel;
}

/** Writes one candidate from the entry's text outside every secret and GM-note block, and from
 * the links the table may show. */
function generatorFor(writing: Writing): WarmGenerator {
	const { db, job, userId, locale, resolved, languageModel } = writing;
	return async (candidate) => {
		const [row] = await db.select().from(entity).where(eq(entity.id, candidate.subjectEntityId!));
		if (!row) throw new Error(`no entry ${candidate.subjectEntityId}`);
		const text = stripMentionSyntax(stripSecretsForPlayers(row.body)).slice(0, TEXT_LIMIT);

		if (candidate.kind === 'npc_draft') {
			return buildNpcDraftGenerator({
				db,
				userId,
				placeName: row.name,
				placeLanguage: row.language,
				placeBody: text,
				resolved,
				languageModel,
				standsOn: { placeId: row.id, text, quote: splitIntoSentences(text)[0] ?? text }
			})(candidate);
		}

		const known = await knowledgeFor(db, job.universeId, [row.id], {
			atSession: await runningTableSession(db, job.universeId),
			locale,
			without: await offScreenClaimIds(db, job.universeId)
		});
		const links = (known.get(row.id) ?? []).map((line) =>
			line.kind === 'fact' ? `${line.label}: ${line.value}` : `${line.label} ${line.other}`
		);
		const result = await withUsage(
			db,
			resolved,
			{ userId, universeId: job.universeId, agent: 'warm', operation: 'warm.brief' },
			() =>
				generateObject({
					model: languageModel,
					schema: briefSchema,
					maxOutputTokens: 400,
					abortSignal: AbortSignal.timeout(30_000),
					system:
						'You write a two-line brief a game master glances at during play: what this is, and ' +
						'what matters about it at the table. At most 40 words. Say only what you are given ' +
						'and invent nothing.\n' +
						`Write in ${LANGUAGE_NAMES[locale]}. Never translate a proper noun.`,
					prompt: `${row.name}\n${text}${links.length > 0 ? `\nLinks: ${links.join('; ')}` : ''}`
				}),
			{
				onOurKey: true,
				extractUsage: (r) => ({
					inputTokens: r.usage.inputTokens ?? 0,
					outputTokens: r.usage.outputTokens ?? 0
				})
			}
		);
		return { payload: { text: result.object.brief.trim() } };
	};
}

export async function runPreparationJob(
	db: Db,
	models: { modelFactory: ModelFactory; gateway: GatewayWrapper },
	job: WarmJobRow
): Promise<{ generated: number; brokeOff: boolean }> {
	const nothing = { generated: 0, brokeOff: false };
	if (await preparationResting(db, job.universeId)) return nothing;
	const [world] = await db
		.select({ ownerUserId: universe.ownerUserId, aiEnabled: universe.aiEnabled })
		.from(universe)
		.where(eq(universe.id, job.universeId));
	if (!world?.aiEnabled) return nothing;
	let resolved: ResolvedModel;
	try {
		resolved = await resolveModel(db, 'cheap');
	} catch (error) {
		if (error instanceof ModelNotConfiguredError) return nothing;
		throw error;
	}
	const locale = toLocale(job.locale) ?? 'en';
	const languageModel = models.gateway(models.modelFactory(resolved));
	const fields = { universeId: job.universeId, reason: job.reason };
	const result = await prepare(
		db,
		{
			universeId: job.universeId,
			reason: job.reason,
			entityId: job.entityId,
			locale,
			modelId: resolved.modelId,
			provider: resolved.provider,
			briefCredits: (await chargeFor(db, 'warm.brief')).credits,
			draftCredits: (await chargeFor(db, 'warm.npc_draft')).credits,
			onError: (error) => log('preparation_failed', fields, error)
		},
		generatorFor({
			db,
			job,
			userId: world.ownerUserId,
			locale,
			resolved,
			languageModel
		}),
		createDbWarmBudgetPort(db)
	);
	// A table open on this world redraws with what is now ready.
	if (result.generated > 0) publishTableEvent(job.universeId, 'prepared', {});
	return result;
}

export interface PreparationRunnerOptions {
	db: Db;
	modelFactory: ModelFactory;
	gateway: GatewayWrapper;
	pollIntervalMs?: number;
	nightSweepMs?: number;
}

/** The night's requests are made from this hour (UTC) on, once per world per day. */
const NIGHT_FROM_HOUR_UTC = 2;
/** Longer than a request can take: some twenty calls of at most half a minute. */
const LEASE_MS = 15 * 60_000;

export function createPreparationRunner(options: PreparationRunnerOptions) {
	const { db } = options;
	const poller = new DurableJobPoller<WarmJobRow>(
		{ pollIntervalMs: options.pollIntervalMs ?? 2_000, maxConcurrent: 2 },
		{
			claimNext: (leaseHolder) =>
				claimPreparation(db, { leaseHolder, leaseMs: LEASE_MS }).catch((error: unknown) => {
					log('preparation_claim_failed', {}, error);
					return null;
				}),
			run: async (job) => {
				const brokeOff = await runPreparationJob(db, options, job).then(
					(result) => result.brokeOff,
					(error: unknown) => {
						log('preparation_failed', { universeId: job.universeId, reason: job.reason }, error);
						return false;
					}
				);
				await finishPreparation(db, job.id, brokeOff).catch((error: unknown) =>
					log('preparation_finish_failed', {}, error)
				);
			}
		}
	);
	const sweep = () => {
		const now = new Date();
		if (now.getUTCHours() < NIGHT_FROM_HOUR_UTC) return;
		scheduleNightPreparation(db, now.toISOString().slice(0, 10)).catch((error: unknown) =>
			log('preparation_night_failed', {}, error)
		);
	};
	let timer: ReturnType<typeof setInterval> | undefined;
	return {
		start() {
			poller.start();
			timer ??= setInterval(sweep, options.nightSweepMs ?? 10 * 60_000);
			timer.unref();
		},
		async stop() {
			clearInterval(timer);
			timer = undefined;
			await poller.stop();
		}
	};
}
