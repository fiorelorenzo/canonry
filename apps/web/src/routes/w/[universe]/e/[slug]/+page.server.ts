import { error, fail, type ActionFailure } from '@sveltejs/kit';
import {
	entityWithKindBySlug,
	gmMentionTargets,
	historyFor,
	latestEntityRevelation,
	revealedDrift,
	mediaAssetsForEntity,
	factsForEntity,
	relationsFor,
	sessionsForUniverse,
	setClaimInterval,
	setEntityAliases,
	universeAccessBySlug,
	ClaimIntervalDuplicateError,
	ClaimIntervalInvalidError,
	ClaimIntervalSessionError,
	ClaimDerivedError,
	ClaimNotFoundError,
	markReadingWrong,
	ReadingCorrectionError,
	resetEntityLanguageToDetected,
	saveEntityBody,
	EntityBodyChangedError,
	setEntityLanguage,
	setSessionOrdinal,
	SessionNotFoundError,
	SessionOrdinalClaimBoundsError,
	SessionOrdinalInvalidError,
	SessionOrdinalTakenError,
	ProposalHasDiffError,
	entriesNotReadYet,
	type Db
} from '@canonry/db';
import { renderClaimLine, renderFlagReason, renderSource } from '@canonry/canon';
import { isLocale, messages, toLocale } from '#lib/i18n/index.ts';
import { ownKeyMessage, priceShown, providerFor } from '#lib/server/own-key.ts';
import { ALIAS_LANGUAGE_PATTERN, type EntityAlias } from '@canonry/lang';
import { ImageModelNotConfiguredError, resolveImageModel, resolveStyle } from '@canonry/media';
import { AiDisabledError, completeEntry, generatePlanDiffs, semanticDiff } from '@canonry/copilot';
import {
	InsufficientCreditsError,
	MissingGatewayEnvError,
	ModelNotConfiguredError,
	UnknownProviderError
} from '@canonry/ai';
import { db } from '#lib/server/db.ts';
import { scheduleCanonSaveJob, scheduleEntityIndexJob } from '#lib/server/jobs/index.ts';
import { identityGateway, modelFactory } from '#lib/server/copilot.ts';
import { normalizeMentions, stripMentionSyntax } from '#lib/markdown.ts';
import {
	changedSentencesForEntity,
	dropCandidateFromPlan,
	pendingUpdateProposalsForEntity,
	ProposalAlreadyDecidedError,
	ProposalNotFoundError,
	rejectProposal,
	hasDraftedPatch
} from '#lib/server/proposals.ts';
import {
	entryReview,
	savePriceCeiling,
	savedChanges,
	savePlanCandidates,
	undraftedByTarget
} from '#lib/server/entry-review.ts';
import { openAuditFlagsForEntity } from '#lib/server/auditFlags.ts';
import { loadPublicEntryPage, publicMentionTargetsFrom } from '#lib/server/players.ts';
import type { AuditFlagView } from '#lib/components/audit/AuditFlagsPanel.svelte';
import { requireProposalDecider } from '#lib/server/proposal-gate.ts';
import type { Actions, PageServerLoad } from './$types';

/** Null when the feature has no active image_model_config row yet - the dialog then says
 * so instead of crashing the whole entry page over a missing admin setup step (#64). */
async function modelSummary(conn: Db, feature: 'portrait' | 'variants' | 'scene') {
	try {
		const model = await resolveImageModel(conn, feature);
		return { provider: model.provider, modelId: model.modelId };
	} catch (err) {
		if (err instanceof ImageModelNotConfiguredError) return null;
		throw err;
	}
}

export const load: PageServerLoad = async ({ params, locals }) => {
	if (!locals.user)
		error(404, messages(locals.locale).entry.errors.universeNotFound(params.universe));

	const conn = db();
	const access = await universeAccessBySlug(conn, params.universe, locals.user.id);
	if (!access) error(404, messages(locals.locale).entry.errors.universeNotFound(params.universe));
	const world = access.universe;

	const current = await entityWithKindBySlug(conn, world.id, params.slug);
	if (!current)
		error(404, messages(locals.locale).entry.errors.entryNotFound(params.slug, world.name));

	// Mention resolution needs every entity's name and aliases, not just this one - a body
	// full of `[[Other Entity]]` has to resolve against the whole universe (#105/#15).
	const universeEntities = await gmMentionTargets(conn, world.id);

	// LOR-1233: a fact is a claim whose object is a value, read with the sentence it came from.
	const facts = (await factsForEntity(conn, current.id)).map((f) => ({
		id: f.id,
		statement: f.statement,
		// Only where the body shown still says the sentence: a fact read in another entry, or in a
		// sentence edited since, has offsets into a text that is not this one.
		span:
			f.sourceEntry.id === current.id &&
			current.body.slice(f.spanStart, f.spanEnd) === f.sourceExcerpt
				? { start: f.spanStart, end: f.spanEnd }
				: null,
		authorKind: f.authorKind,
		read: f.read,
		sourceEntry:
			f.sourceEntry.id === current.id
				? null
				: { name: f.sourceEntry.name, slug: f.sourceEntry.slug },
		// A quoted excerpt is read as prose, not rendered as markdown, so `[[Name]]` reduces
		// to `Name` here; the stored span itself (used for the in-body highlight) is untouched.
		sourceExcerpt: stripMentionSyntax(f.sourceExcerpt)
	}));

	const [
		relations,
		history,
		mediaAssets,
		style,
		portraitPrice,
		variantsPrice,
		completePrice,
		portraitModel,
		variantsModel,
		pendingProposals,
		review,
		scenePrice,
		sceneModel,
		openFlags,
		revealedIn,
		sessions,
		playersView,
		olderVersions
	] = await Promise.all([
		relationsFor(conn, current.id, locals.locale),
		historyFor(conn, current.id),
		mediaAssetsForEntity(conn, current.id),
		resolveStyle(conn, current.id),
		priceShown(conn, locals.user.id, 'image.portrait', 'replicate'),
		priceShown(conn, locals.user.id, 'image.variants', 'replicate'),
		// Round fifteen T1 (#428): the complete control's tooltip states its own cost (G11), the
		// same way `cover.generateHint` does next to its button: what the `complete` action will
		// charge this user for `entry.complete`, which is nothing on their own key.
		providerFor(conn, 'premium').then((provider) =>
			priceShown(conn, locals.user!.id, 'entry.complete', provider)
		),
		modelSummary(conn, 'portrait'),
		modelSummary(conn, 'variants'),
		pendingUpdateProposalsForEntity(conn, world.id, current.id),
		// LOR-1594: the pane's change review, for whoever may decide it.
		access.role === 'viewer' ? null : entryReview(conn, world.id, current, locals.user.id),
		// #258: the picker the editor opens in place prices a scene image.
		priceShown(conn, locals.user!.id, 'image.scene', 'replicate'),
		modelSummary(conn, 'scene'),
		openAuditFlagsForEntity(conn, world.id, current.id),
		// Issue #530 (round eighteen, GM half): "which session was this revealed in, and
		// when" - the aside's own one-liner (S5), not the prose. `undefined` when this
		// entity has no confirmed 'entity' revelation at all, which the page below reads
		// as "not yet revealed".
		latestEntityRevelation(conn, current.id),
		// LOR-1234: the sessions an interval can start or end at, in table order, for the
		// relations panel's form.
		sessionsForUniverse(conn, world.id),
		// LOR-1581: the "Players view" is `/p`'s own page, loaded by `/p`'s own loader.
		loadPublicEntryPage(conn, world.id, world.slug, current.slug, locals.locale),
		// LOR-1583: set when the players still read the version of an earlier reveal.
		revealedDrift(conn, world.id, current.id)
	]);

	// V6 = A, #499: which of the entry's own sentences a pending proposal would replace or
	// remove, and which proposal to point the change bar at - re-diffed live against
	// `current.body` rather than a stored snapshot, see `changedSentencesForEntity`'s own
	// comment for why. An array of records over the wire (not a `Map`) so the page
	// component owns reconstructing it, matching every other derived prop this load
	// already returns as plain JSON.
	const markedSentences = [...changedSentencesForEntity(current.body, pendingProposals)].map(
		([sentence, proposal]) => ({
			sentence,
			proposalId: proposal.proposalId,
			planId: proposal.planId
		})
	);

	// C9 = B, #55: the badge's count and the aside's list read the same resolved flags -
	// mapped to a plain view here (statement text and current entity slugs only) so the
	// component never has to know a flag's evidence column is shaped like
	// `packages/copilot`'s `AuditFlagStatement`. `stripMentionSyntax` on the quoted text,
	// same treatment `facts.sourceExcerpt` gets above: a quote is read as prose, and the
	// stored span (untouched here) is what the guardrail-3 evidence actually anchors to.
	const auditFlags: AuditFlagView[] = openFlags.map((flag): AuditFlagView => {
		if (flag.kind === 'rules') {
			// LOR-1306: the words are written here, in the reader's language, from what the flag
			// stored (guardrail 7's vocabulary check holds every template).
			const locale = locals.locale;
			const slugOf = (id: string) => flag.entities.get(id)?.slug ?? null;
			const entries = new Map<string, { id: string; name: string; slug: string }>();
			const note = (id: string) => {
				const found = flag.entities.get(id);
				if (found) entries.set(id, found);
			};
			note(flag.evidence.subject.id);
			for (const claim of flag.evidence.claims) {
				if (claim.quote) note(claim.quote.entityId);
				if ('entity' in claim.object) note(claim.object.entity.id);
			}
			return {
				kind: 'rules',
				id: flag.proposal.id,
				reason: renderFlagReason(flag.evidence, locale),
				claims: flag.evidence.claims.map((claim) => ({
					claimId: claim.claimId,
					line: renderClaimLine(claim, locale),
					saidBy: renderSource(claim.sourceKind, locale),
					quote: claim.quote
						? {
								text: claim.quote.text,
								entityName: flag.entities.get(claim.quote.entityId)?.name ?? claim.quote.entityName,
								entitySlug: slugOf(claim.quote.entityId)
							}
						: null,
					isReading: claim.sourceKind === 'reading'
				})),
				entries: [...entries.values()]
			};
		}
		return {
			kind: 'audit',
			id: flag.proposal.id,
			rationale: flag.proposal.rationale,
			statements: [
				{
					entityId: flag.statements[0].entityId,
					entityName: flag.entities[0].name,
					entitySlug: flag.entities[0].slug,
					statement: stripMentionSyntax(flag.statements[0].statement)
				},
				{
					entityId: flag.statements[1].entityId,
					entityName: flag.entities[1].name,
					entitySlug: flag.entities[1].slug,
					statement: stripMentionSyntax(flag.statements[1].statement)
				}
			]
		};
	});

	return {
		universe: {
			slug: world.slug,
			name: world.name,
			id: world.id,
			aiEnabled: world.aiEnabled,
			// Issue #408, decision S3: the one condition every generate control and the
			// generate endpoint itself gate on - read straight off the row `_context.ts`
			// already loads for the endpoint, never redefined as a second query.
			hasImageStyle: world.imageStyleId !== null
		},
		// LOR-1303: something here has not been read into claims, said to the GM side only.
		notReadYet:
			access.role !== 'viewer' && (await entriesNotReadYet(conn, [current.id])).has(current.id),
		entity: {
			id: current.id,
			type: current.type,
			name: current.name,
			slug: current.slug,
			aliases: current.aliases,
			body: current.body,
			// LOR-1232: decides between two entries that both go by one alias when this body's
			// mentions are resolved, and is what the language control (#347) shows.
			language: toLocale(current.language),
			languageSource: current.languageSource,
			// LOR-1234: set for a session and null otherwise, which decides whether the control
			// is offered at all.
			sessionOrdinal: current.sessionOrdinal,
			imagePromptModifier: current.imagePromptModifier,
			// O2 (#284): the band above the title and the Images section's "cover" badge read
			// this same field, so there is one answer to "which picture is the cover" on the
			// page. Guardrail 6 is not this loader's business - this is the GM's own surface,
			// and `/p/<slug>` resolves its own cover against visible, revealed assets only.
			coverAssetId: current.coverAssetId,
			visibility: current.visibility,
			updatedAt: current.updatedAt,
			// Issue #530 (round eighteen, GM half): `latestEntityRevelation`'s own answer,
			// passed straight through - `null`, not `undefined`, so it survives SvelteKit's
			// devalue serialization the same way every other optional field on this object
			// already does.
			revealedIn: revealedIn ?? null
		},
		mentionTargets: universeEntities,
		// For the editor's own preview of the players' side of unsaved text.
		publicMentionTargets: publicMentionTargetsFrom(universeEntities),
		playersView: playersView ?? null,
		olderVersion: olderVersions[0] ?? null,
		canReveal: access.role !== 'viewer',
		markedSentences,
		review,
		canWrite: access.role !== 'viewer',
		// RD9: what a save can spend, on the Save button. Nothing with generation off.
		savePrice:
			access.role !== 'viewer' && world.aiEnabled
				? await savePriceCeiling(conn, locals.user.id)
				: 0,
		audit: {
			flags: auditFlags
		},
		// Round fifteen T1 (#428): the icon button's tooltip states this before the click
		// spends it (G11), the same shape `media.generate.portrait.price` already gives
		// `EntryCoverPlaceholder`/`MediaGallery`'s own generate buttons.
		complete: {
			price: completePrice
		},
		relations,
		sessions: sessions.map((s) => ({ ordinal: s.ordinal, name: s.name })),
		history,
		facts,
		media: {
			assets: mediaAssets.map((asset) => ({
				id: asset.id,
				mimeType: asset.mimeType,
				generated: asset.generated,
				gmOnly: asset.gmOnly,
				credits: asset.credits,
				createdAt: asset.createdAt
			})),
			style,
			scene: { price: scenePrice, model: sceneModel },
			generate: {
				portrait: { price: portraitPrice, model: portraitModel },
				variants: { price: variantsPrice, model: variantsModel }
			}
		}
	};
};

/**
 * `dismissFlag`: the flag's only decision, per guardrail 7/`ProposalCannotBeAcceptedError`
 * - `rejectProposal`, never `acceptProposal`, since a flag carries no patch. `complete`:
 * issue #54, runs `completeEntry` and lands its output as a normal pending `update`
 * proposal (guardrail 1), then immediately dismisses it again if the draft turned out to
 * change nothing - a proposal whose `after` is semantically identical to `before` is not
 * "something to review", it is the model declining to add anything (`completeEntry`'s own
 * system prompt allows this explicitly), so leaving it pending would show a false pending
 * count for zero real content.
 */
async function requireAccess(locals: App.Locals, universeSlug: string) {
	if (!locals.user) error(404, messages(locals.locale).entry.errors.universeNotFound(universeSlug));
	const conn = db();
	const access = await universeAccessBySlug(conn, universeSlug, locals.user.id);
	if (!access) error(404, messages(locals.locale).entry.errors.universeNotFound(universeSlug));
	return { conn, world: access.universe, role: access.role, userId: locals.user.id };
}

/** The whole number a select posted, or null for "no limit" (the `open` option, or nothing).
 * `undefined` is a value that is not one. */
function ordinalField(raw: FormDataEntryValue | null): number | null | undefined {
	if (typeof raw !== 'string' || raw.trim() === '' || raw === 'open') return null;
	return /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : undefined;
}

/** A save writes a human revision and schedules what reads it (SPEC.md §5.1/§5.2). Behind the
 * same membership check every action has: SvelteKit runs an action before any layout load. */
async function loadEntry(locals: App.Locals, universeSlug: string, entrySlug: string) {
	const access = await requireAccess(locals, universeSlug);
	const current = await entityWithKindBySlug(access.conn, access.world.id, entrySlug);
	if (!current)
		error(404, messages(locals.locale).entry.errors.entryNotFound(entrySlug, access.world.name));
	return { ...access, current };
}

export const actions: Actions = {
	/** The writing state's one explicit write (B2 = C: no autosave, because propagation
	 * triggers on save). The page stays where it is (RD9): the answer carries the revision so
	 * it can tell the read of this save from an older one. */
	save: async ({ request, params, locals }) => {
		const { conn, world, current, role, userId } = await loadEntry(
			locals,
			params.universe,
			params.slug
		);
		// A viewer can see this page but may not write to it - a 403, not a 404, since
		// existence is not what is being hidden here.
		if (role === 'viewer') error(403, messages(locals.locale).entry.errors.viewerCannotEdit);

		const form = await request.formData();
		const rawBody = form.get('body');
		// What the writing started from, so a save never lands on text its writer has not seen.
		const rawBase = form.get('base');
		if (typeof rawBody !== 'string' || typeof rawBase !== 'string') {
			return fail(400, { saveError: messages(locals.locale).entry.errors.missingBody });
		}

		// Browsers submit a form field's newlines as CRLF; every body here uses `\n`. The
		// mentions are normalised against the entries that exist now (#105 acceptance).
		const body = normalizeMentions(
			rawBody.replace(/\r\n/g, '\n'),
			await gmMentionTargets(conn, world.id),
			current.language
		);
		const history = await historyFor(conn, current.id);

		// One write path for the revision, the body and its language (SPEC.md §17), attributed
		// to the signed-in account (issue #86).
		let saved;
		try {
			saved = await saveEntityBody(conn, {
				universeId: world.id,
				entityId: current.id,
				entityName: current.name,
				entityAliases: current.aliases,
				parentRevisionId: history[0]?.id,
				authorUserId: userId,
				body,
				current: { language: current.language, languageSource: current.languageSource },
				expectedBody: rawBase.replace(/\r\n/g, '\n')
			});
		} catch (err) {
			if (err instanceof EntityBodyChangedError) {
				return fail(409, { conflict: err.currentBody });
			}
			throw err;
		}

		// An entry that was empty and still is has nothing to read, and no job would ever answer
		// for it.
		const nothingToRead = current.body === '' && body === '';
		if (!nothingToRead) {
			// Scheduled after the commit above, so the job reads a body Postgres has written.
			scheduleCanonSaveJob({
				universeId: world.id,
				entityId: current.id,
				entityName: current.name,
				userId,
				oldBody: current.body,
				newBody: body,
				// The worker cannot negotiate a locale from a request that has ended.
				locale: locals.locale,
				triggerRevisionId: saved.revisionId
			});
		}

		return {
			saved: { revisionId: saved.revisionId, at: saved.savedAt.getTime(), nothingToRead }
		};
	},

	/** LOR-1234 (B20): the session's place on the table's timeline. A number another session has
	 * is refused and so is one that would take this session across a number a relation's
	 * interval starts or ends at, each in the GM's language and with nothing changed. */
	setOrdinal: async ({ request, params, locals }) => {
		const { conn, world, current, role } = await loadEntry(locals, params.universe, params.slug);
		const t = messages(locals.locale).entry.errors;
		if (role === 'viewer') error(403, t.viewerCannotChangeOrdinal);

		const raw = (await request.formData()).get('ordinal');
		const text = typeof raw === 'string' ? raw.trim() : '';
		const ordinal = /^\d+$/.test(text) ? Number(text) : Number.NaN;
		try {
			const saved = await setSessionOrdinal(conn, {
				universeId: world.id,
				entityId: current.id,
				ordinal
			});
			return { sessionOrdinal: saved.ordinal };
		} catch (err) {
			if (err instanceof SessionOrdinalInvalidError)
				return fail(400, { ordinalError: t.ordinalInvalid });
			if (err instanceof SessionNotFoundError)
				return fail(400, { ordinalError: t.ordinalNotASession });
			if (err instanceof SessionOrdinalTakenError)
				return fail(409, { ordinalError: t.ordinalTaken(err.ordinal, err.heldBy.name) });
			if (err instanceof SessionOrdinalClaimBoundsError) {
				// The way out is to edit those claims, so they are named: what each says, with
				// the entries it joins, in the predicate's words in the GM's language.
				const m = messages(locals.locale);
				return fail(409, {
					ordinalError: t.ordinalCrossesClaims(err.from, err.to, err.claimCount),
					ordinalBlockers: err.claims.map((c) => ({
						id: c.id,
						predicate: m.relationTypeLabel(c.predicateKey)?.label ?? c.predicateLabel,
						read: c.read,
						subject: c.subject,
						object: c.object,
						text: c.text,
						validFrom: c.validFrom,
						validTo: c.validTo,
						validLabel: c.validLabel
					})),
					ordinalBlockersTotal: err.claimCount
				});
			}
			throw err;
		}
	},

	/** SPEC.md §17: the entry's own language. `auto` goes back to detection and runs it now;
	 * `unsure` is the explicit "not sure / mixed" answer, never re-guessed. */
	setLanguage: async ({ request, params, locals }) => {
		const { conn, current, role } = await loadEntry(locals, params.universe, params.slug);
		const t = messages(locals.locale).entry.errors;
		if (role === 'viewer') error(403, t.viewerCannotChangeLanguage);

		const choice = (await request.formData()).get('language');
		if (typeof choice !== 'string') return fail(400, { languageError: t.missingLanguageChoice });

		if (choice === 'auto') {
			return await resetEntityLanguageToDetected(conn, { entityId: current.id });
		}
		if (choice === 'unsure') {
			return await setEntityLanguage(conn, { entityId: current.id, language: null });
		}
		if (!isLocale(choice)) return fail(400, { languageError: t.unknownLanguage(choice) });
		return await setEntityLanguage(conn, { entityId: current.id, language: choice });
	},

	/** C3: a candidate this entry's saves found, dropped before any draft is written. Scoped to
	 * those candidates, so this route cannot drop another entry's or another world's. */
	drop: async ({ request, params, locals }) => {
		const { conn, world, current, role } = await loadEntry(locals, params.universe, params.slug);
		requireProposalDecider({ role }, locals.locale);
		const proposalId = (await request.formData()).get('proposalId');
		const t = messages(locals.locale);
		const mine = await savePlanCandidates(conn, world.id, current.id);
		const wanted = mine.find((c) => c.row.id === proposalId)?.row;
		if (!wanted) return fail(404, { dropError: t.entry.review.cannotDrop });
		// The row on screen stands for every undrafted candidate of this entry's saves that
		// touches the same entry.
		const ids = undraftedByTarget(mine)
			.find((group) => group.some((c) => c.row.id === wanted.id))
			?.map((c) => c.row.id) ?? [wanted.id];
		try {
			for (const id of ids) {
				await dropCandidateFromPlan(conn, { universeId: world.id, proposalId: id });
			}
			return { dropped: wanted.id };
		} catch (err) {
			if (
				err instanceof ProposalNotFoundError ||
				err instanceof ProposalAlreadyDecidedError ||
				err instanceof ProposalHasDiffError
			) {
				return fail(409, { dropError: t.entry.review.cannotDrop });
			}
			throw err;
		}
	},

	/** RD9: drafting starts only here, from the button that carries its price: one draft for each
	 * entry the button was pressed for, written against the edits that found it. What has turned
	 * up since the page listed them is not drafted, and not charged. */
	draft: async ({ request, params, locals }) => {
		const { conn, world, current, userId, role } = await loadEntry(
			locals,
			params.universe,
			params.slug
		);
		requireProposalDecider({ role }, locals.locale);
		const listed = new Set((await request.formData()).getAll('proposalId'));
		const groups = undraftedByTarget(await savePlanCandidates(conn, world.id, current.id))
			.map((group) => group.slice(0, group.findIndex((c) => listed.has(c.row.id)) + 1))
			.filter((group) => group.length > 0);
		const chosen = new Set(groups.map((group) => group.at(-1)!.row.id));
		const diff = await savedChanges(
			conn,
			groups.flat().map((c) => c.triggerRevisionId)
		);
		const plans = new Set(groups.flatMap((group) => group.at(-1)!.row.planId ?? []));
		const t = messages(locals.locale);
		let failed: ActionFailure<{ draftError: string }> | null = null;
		try {
			for (const planId of plans) {
				await generatePlanDiffs({
					db: conn,
					userId,
					universeId: world.id,
					planId,
					editedEntityId: current.id,
					editedEntityName: current.name,
					diff,
					// The reader's language for each diff's summary; the target entry's own for the
					// drafted prose, which `generatePlanDiffs` reads per candidate (SPEC.md §17).
					locale: locals.locale,
					modelFactory,
					gateway: identityGateway,
					proposalIds: chosen
				});
			}
		} catch (err) {
			const keyFailed = ownKeyMessage(locals.locale, err);
			if (keyFailed) {
				failed = fail(502, { draftError: keyFailed });
			} else if (err instanceof AiDisabledError) {
				failed = fail(403, { draftError: t.entry.complete.aiOff });
			} else if (err instanceof InsufficientCreditsError) {
				failed = fail(402, { draftError: t.entry.review.outOfCredits });
			} else if (
				err instanceof MissingGatewayEnvError ||
				err instanceof ModelNotConfiguredError ||
				err instanceof UnknownProviderError
			) {
				console.error(
					JSON.stringify({ event: 'entry_draft_failed', universeId: world.id, error: err.message })
				);
				failed = fail(503, { draftError: t.entry.review.cannotDraft });
			} else {
				throw err;
			}
		}
		// An older save's candidate for the same entry is covered by the draft, once there is one.
		const after = await savePlanCandidates(conn, world.id, current.id);
		const drafted = new Set(after.filter((c) => hasDraftedPatch(c.row.patch)).map((c) => c.row.id));
		for (const group of groups) {
			if (!drafted.has(group.at(-1)!.row.id)) continue;
			for (const older of group.slice(0, -1)) {
				await dropCandidateFromPlan(conn, { universeId: world.id, proposalId: older.row.id });
			}
		}
		return failed ?? { drafted: true };
	},

	/** LOR-1234: when a relationship holds, set on every claim behind one row of the relations
	 * panel (several sources can say one edge over one interval, and they move together). */
	setInterval: async ({ request, params, locals }) => {
		const { conn, world, role } = await requireAccess(locals, params.universe);
		const t = messages(locals.locale).entry.errors;
		if (role === 'viewer') error(403, t.viewerCannotChangeInterval);
		const current = await entityWithKindBySlug(conn, world.id, params.slug);
		if (!current)
			error(404, messages(locals.locale).entry.errors.entryNotFound(params.slug, world.name));

		const data = await request.formData();
		const claimIds = data.getAll('claimId').filter((id): id is string => typeof id === 'string');
		if (claimIds.length === 0) return fail(400, { intervalError: t.missingClaims });
		const validFrom = ordinalField(data.get('validFrom'));
		const validTo = ordinalField(data.get('validTo'));
		if (validFrom === undefined || validTo === undefined) {
			return fail(400, { intervalError: t.intervalNotOrdinal });
		}
		const label = data.get('validLabel');
		try {
			await setClaimInterval(conn, {
				universeId: world.id,
				entityId: current.id,
				claimIds,
				interval: { validFrom, validTo, validLabel: typeof label === 'string' ? label : null }
			});
			return { intervalSaved: claimIds };
		} catch (err) {
			if (err instanceof ClaimIntervalInvalidError) {
				// Each refusal says its own reason, in the order the rules are checked.
				const first = err.violations[0];
				const message =
					first === 'endsBeforeItStarts'
						? t.intervalInvalid
						: first === 'labelTooLong'
							? t.intervalLabelTooLong
							: t.intervalNotOrdinal;
				return fail(400, { intervalError: message });
			}
			if (err instanceof ClaimIntervalSessionError)
				return fail(400, { intervalError: t.intervalSessionMissing(err.missing.join(', ')) });
			if (err instanceof ClaimIntervalDuplicateError)
				return fail(409, { intervalError: t.intervalDuplicate });
			if (err instanceof ClaimNotFoundError) return fail(404, { intervalError: t.claimNotFound });
			if (err instanceof ClaimDerivedError) return fail(400, { intervalError: t.intervalDerived });
			throw err;
		}
	},

	/** LOR-1232 (B50, B54): the GM sets the entry's aliases and each one's language. The whole
	 * list arrives as one JSON field and is refused whole when it is not a list of `{ text,
	 * language }` with a language that is an interface locale or null: a token the GM could not
	 * have picked is a forged post, not a typo to normalise. */
	setAliases: async ({ request, params, locals }) => {
		const { conn, world, role, userId } = await requireAccess(locals, params.universe);
		const t = messages(locals.locale).entry.errors;
		if (role === 'viewer') error(403, t.viewerCannotChangeAliases);
		const current = await entityWithKindBySlug(conn, world.id, params.slug);
		if (!current)
			error(404, messages(locals.locale).entry.errors.entryNotFound(params.slug, world.name));

		const raw = (await request.formData()).get('aliases');
		let parsed: unknown;
		try {
			parsed = JSON.parse(typeof raw === 'string' ? raw : '');
		} catch {
			return fail(400, { aliasesError: t.aliasesInvalid });
		}
		if (!Array.isArray(parsed)) return fail(400, { aliasesError: t.aliasesInvalid });
		const aliases: EntityAlias[] = [];
		for (const item of parsed) {
			const { text, language } = (item ?? {}) as { text?: unknown; language?: unknown };
			if (typeof text !== 'string' || (language !== null && typeof language !== 'string'))
				return fail(400, { aliasesError: t.aliasesInvalid });
			// The editor offers the interface locales, but a subtag that arrived another way (an
			// import's `alias_languages`) is as valid, and refusing the whole save for it would
			// make the GM delete it to change anything else.
			if (language !== null && !ALIAS_LANGUAGE_PATTERN.test(language))
				return fail(400, { aliasesError: t.aliasLanguageUnknown(language) });
			aliases.push({ text, language });
		}
		await setEntityAliases(conn, {
			universeId: world.id,
			entityId: current.id,
			aliases,
			authorUserId: userId
		});
		// The entry's own point in the index embeds its name and aliases (#703), so an alias
		// edit is a reason to re-embed it. Index only: no body moved, so propagation and audit
		// have nothing to run on.
		scheduleEntityIndexJob({
			universeId: world.id,
			entityId: current.id,
			entityName: current.name,
			userId,
			locale: locals.locale
		});
		return { aliasesSaved: true };
	},

	dismissFlag: async ({ request, params, locals }) => {
		const { conn, world, userId, role } = await requireAccess(locals, params.universe);
		requireProposalDecider({ role }, locals.locale);
		const data = await request.formData();
		const proposalId = data.get('proposalId');
		if (typeof proposalId !== 'string')
			return fail(400, { error: messages(locals.locale).entry.errors.missingProposalId });
		try {
			const rejected = await rejectProposal(conn, {
				universeId: world.id,
				proposalId,
				reason: null,
				decidedBy: userId
			});
			return { id: rejected.id };
		} catch (err) {
			if (err instanceof ProposalNotFoundError || err instanceof ProposalAlreadyDecidedError) {
				return fail(409, { error: err.message });
			}
			throw err;
		}
	},

	/** LOR-1306: "the reading is wrong", on a claim a flag stands on that was read from the GM's own
	 * text. Retracts the claim, writes a reading correction (so no later reading writes it again),
	 * dismisses the flag with that reason and brings the derived claims and the flags of the entries
	 * it joined up to date, in one transaction. */
	readingWrong: async ({ request, params, locals }) => {
		const { conn, world, userId, role } = await requireAccess(locals, params.universe);
		requireProposalDecider({ role }, locals.locale);
		const data = await request.formData();
		const proposalId = data.get('proposalId');
		const claimId = data.get('claimId');
		if (typeof proposalId !== 'string' || typeof claimId !== 'string') {
			return fail(400, { error: messages(locals.locale).entry.errors.missingProposalId });
		}
		try {
			await markReadingWrong(conn, {
				universeId: world.id,
				flagProposalId: proposalId,
				claimId,
				decidedBy: userId
			});
			return { id: proposalId };
		} catch (err) {
			if (err instanceof ReadingCorrectionError) {
				return fail(409, { error: messages(locals.locale).entry.audit.readingCorrectionRefused });
			}
			throw err;
		}
	},

	complete: async ({ params, locals }) => {
		const { conn, world, userId, role } = await requireAccess(locals, params.universe);
		requireProposalDecider({ role }, locals.locale);
		const current = await entityWithKindBySlug(conn, world.id, params.slug);
		if (!current)
			error(404, messages(locals.locale).entry.errors.entryNotFound(params.slug, world.name));

		try {
			const result = await completeEntry({
				db: conn,
				userId,
				universeId: world.id,
				entityId: current.id,
				// Speech follows the reader; the drafted body follows this entry's own language,
				// which `completeEntry` reads from the entity itself (SPEC.md §17).
				locale: locals.locale,
				modelFactory,
				gateway: identityGateway
			});
			const patch = result.proposal.patch as { before: string; after: string };
			if (semanticDiff(patch.before, patch.after).length === 0) {
				await rejectProposal(conn, {
					universeId: world.id,
					proposalId: result.proposal.id,
					reason: null,
					decidedBy: userId
				});
				return { completeEmpty: true };
			}
			return { completed: true };
		} catch (err) {
			if (err instanceof AiDisabledError) {
				return fail(403, { completeError: messages(locals.locale).entry.complete.aiOff });
			}
			const keyFailed = ownKeyMessage(locals.locale, err);
			if (keyFailed) return fail(502, { completeError: keyFailed });
			if (err instanceof UnknownProviderError) {
				return fail(503, {
					completeError: messages(locals.locale).entry.errors.completeCannotRun(err.message)
				});
			}
			throw err;
		}
	}
};
