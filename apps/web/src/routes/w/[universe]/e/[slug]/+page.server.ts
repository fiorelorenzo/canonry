import { error, fail } from '@sveltejs/kit';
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
	keptLinkIds,
	setLinkMark,
	unansweredClaimIds,
	universeAccessBySlug,
	ClaimIntervalDuplicateError,
	ClaimIntervalInvalidError,
	ClaimIntervalSessionError,
	ClaimDerivedError,
	ClaimNotFoundError,
	resetEntityLanguageToDetected,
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
import { isLocale, messages, toLocale } from '#lib/i18n/index.ts';
import { ownKeyMessage, priceShown, providerFor } from '#lib/server/own-key.ts';
import { ALIAS_LANGUAGE_PATTERN, mentionNames, type EntityAlias } from '@canonry/lang';
import { ImageModelNotConfiguredError, resolveImageModel, resolveStyle } from '@canonry/media';
import {
	AiDisabledError,
	completeEntry,
	emptyCompletionIsFree,
	EntryTooLongError,
	semanticDiff
} from '@canonry/copilot';
import { InsufficientCreditsError, UnknownProviderError } from '@canonry/ai';
import { db } from '#lib/server/db.ts';
import { scheduleEntityIndexJob } from '#lib/server/jobs/index.ts';
import { identityGateway, modelFactory } from '#lib/server/copilot.ts';
import { writeEntryText } from '#lib/server/entry-save.ts';
import { stripMentionSyntax } from '#lib/markdown.ts';
import {
	changedSentencesForEntity,
	pendingUpdateProposalsForEntity,
	ProposalAlreadyDecidedError,
	ProposalNotFoundError,
	rejectProposal
} from '#lib/server/proposals.ts';
import {
	draftForEntry,
	draftRefusal,
	dropUndrafted,
	entryReview,
	savePriceCeiling,
	savePlanCandidates
} from '#lib/server/entry-review.ts';
import { flagView, openAuditFlagsForEntity } from '#lib/server/auditFlags.ts';
import { rootKindsBySlug } from '#lib/server/kinds.ts';
import {
	loadPublicEntryPage,
	publicMentionTargetsFrom,
	targetsNamed
} from '#lib/server/players.ts';
import type { Actions, PageServerLoad } from './$types';
import { entryOverLimit, overLimit } from '#lib/server/over-limit.ts';
import { MAX_ENTRY_BODY_CHARS, MAX_NAME_CHARS } from '#lib/bounds.ts';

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

	const [
		universeEntities,
		factRows,
		kept,
		notReadYet,
		savePrice,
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
		// Mention resolution needs every entity's name and aliases, not just this one - a body
		// full of `[[Other Entity]]` has to resolve against the whole universe (#105/#15).
		gmMentionTargets(conn, world.id),
		// LOR-1233: a fact is a claim whose object is a value, read with the sentence it came from.
		factsForEntity(conn, current.id),
		// LOR-1895: which of this entry's links the GM keeps.
		keptLinkIds(conn, world.id),
		// LOR-1303: something here has not been read into claims.
		entriesNotReadYet(conn, [current.id]).then((ids) => ids.has(current.id)),
		// RD9: what a save can spend, on the Save button. Nothing with generation off.
		world.aiEnabled ? savePriceCeiling(conn, locals.user.id) : 0,
		relationsFor(conn, current.id, locals.locale),
		historyFor(conn, current.id),
		mediaAssetsForEntity(conn, current.id),
		resolveStyle(conn, current.id),
		priceShown(conn, locals.user.id, 'image.portrait', 'replicate'),
		priceShown(conn, locals.user.id, 'image.variants', 'replicate'),
		// Round fifteen T1 (#428): the complete control's tooltip states its own cost (G11): what
		// the `complete` action will charge this user for `entry.complete`, which is nothing on
		// their own key.
		providerFor(conn, 'premium').then((provider) =>
			priceShown(conn, locals.user!.id, 'entry.complete', provider)
		),
		modelSummary(conn, 'portrait'),
		modelSummary(conn, 'variants'),
		pendingUpdateProposalsForEntity(conn, world.id, current.id),
		// LOR-1594: the pane's change review.
		entryReview(conn, world.id, current, locals.user.id, locals.locale),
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

	const facts = factRows.map((f) => ({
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
	// LOR-1895: which of this entry's links nobody has answered for.
	const unanswered = await unansweredClaimIds(conn, world.id, [
		...facts.map((fact) => fact.id),
		...relations.flatMap((relation) => relation.claimIds)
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

	// C9 = B, #55: the badge's count and the aside's list read the same flags.
	const auditFlags = openFlags.map((flag) => flagView(flag, locals.locale));
	// LOR-1994: the names the page's text and new names use; writing fetches the rest.
	const named = targetsNamed(universeEntities, [
		...mentionNames(current.body),
		...review.newNames.map((name) => name.name)
	]);
	const kindOf = await rootKindsBySlug(
		conn,
		world.id,
		named.map((target) => target.slug)
	);
	const mentionTargets = named.map((target) => ({ ...target, kind: kindOf.get(target.slug) }));

	return {
		universe: {
			slug: world.slug,
			name: world.name,
			id: world.id,
			aiEnabled: world.aiEnabled,
			// Issue #408, decision S3: the one condition every generate control and the
			// generate endpoint itself gate on - read straight off the row `_context.ts`
			// already loads for the endpoint, never redefined as a second query.
			hasImageStyle: world.imageStyleId !== null || world.imageStyleDeclined
		},
		notReadYet,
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
		mentionTargets,
		// For the editor's own preview of the players' side of unsaved text.
		publicMentionTargets: publicMentionTargetsFrom(mentionTargets),
		playersView: playersView ?? null,
		olderVersion: olderVersions[0] ?? null,
		markedSentences,
		review,
		savePrice,
		audit: {
			flags: auditFlags
		},
		// Round fifteen T1 (#428): the icon button's tooltip states this before the click
		// spends it (G11), the same shape `media.generate.portrait.price` already gives
		// `EntryCoverPlaceholder`/`MediaGallery`'s own generate buttons.
		complete: {
			price: completePrice,
			/** Past the free ones, a draft that finds nothing costs the price too. */
			emptyIsFree: await emptyCompletionIsFree(conn, locals.user!.id)
		},
		relations: relations.map((relation) => ({
			...relation,
			onlyYou: relation.claimIds.every((id) => kept.has(id)),
			unanswered: relation.claimIds.some((id) => unanswered.has(id))
		})),
		sessions: sessions.map((s) => ({ ordinal: s.ordinal, name: s.name })),
		// The pane says how many versions there are and whose the last one is; the history view
		// has the rest (LOR-1605).
		history: {
			count: history.length,
			last: history[0] && {
				at: history[0].createdAt,
				authorKind: history[0].authorKind,
				authorName: history[0].authorName ?? history[0].acceptedByName
			}
		},
		facts: facts.map((fact) => ({
			...fact,
			onlyYou: kept.has(fact.id),
			unanswered: unanswered.has(fact.id)
		})),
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
 * `complete`:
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
	return { conn, world: access.universe, userId: locals.user.id };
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
		const { conn, world, current, userId } = await loadEntry(locals, params.universe, params.slug);

		const form = await request.formData();
		const rawBody = form.get('body');
		// What the writing started from, so a save never lands on text its writer has not seen.
		const rawBase = form.get('base');
		if (typeof rawBody !== 'string' || typeof rawBase !== 'string') {
			return fail(400, { saveError: messages(locals.locale).entry.errors.missingBody });
		}

		const over = entryOverLimit(locals.locale, rawBody, current.body);
		if (over) return fail(400, { saveError: over });

		const history = await historyFor(conn, current.id);
		try {
			return {
				saved: await writeEntryText(conn, {
					universeId: world.id,
					entry: current,
					parentRevisionId: history[0]?.id,
					body: rawBody,
					base: rawBase,
					userId,
					locale: locals.locale
				})
			};
		} catch (err) {
			if (err instanceof EntityBodyChangedError) {
				return fail(409, { conflict: err.currentBody });
			}
			throw err;
		}
	},

	/** LOR-1234 (B20): the session's place on the table's timeline. A number another session has
	 * is refused and so is one that would take this session across a number a relation's
	 * interval starts or ends at, each in the GM's language and with nothing changed. */
	setOrdinal: async ({ request, params, locals }) => {
		const { conn, world, current } = await loadEntry(locals, params.universe, params.slug);
		const t = messages(locals.locale).entry.errors;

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
		const { conn, current } = await loadEntry(locals, params.universe, params.slug);
		const t = messages(locals.locale).entry.errors;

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
	 * this entry's own saves, so no other proposal can be dropped from here. */
	drop: async ({ request, params, locals }) => {
		const { conn, world, current } = await loadEntry(locals, params.universe, params.slug);
		const proposalId = (await request.formData()).get('proposalId');
		const t = messages(locals.locale);
		const mine = await savePlanCandidates(conn, world.id, current.id);
		if (typeof proposalId !== 'string' || !mine.some((c) => c.row.id === proposalId)) {
			return fail(404, { dropError: t.entry.review.cannotDrop });
		}
		try {
			return { dropped: await dropUndrafted(conn, world.id, proposalId) };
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

	/** RD9: drafting starts only here, from the button that carries its price. */
	draft: async ({ request, params, locals }) => {
		const { conn, world, current, userId } = await loadEntry(locals, params.universe, params.slug);
		const { refused, unchanged } = await draftForEntry(conn, {
			universeId: world.id,
			entry: current,
			listed: new Set((await request.formData()).getAll('proposalId')),
			userId,
			locale: locals.locale
		});
		if (!refused) return { drafted: true, unchanged };
		const { status, message } = draftRefusal(refused, locals.locale);
		return fail(status, { draftError: message });
	},

	/** LOR-1234: when a relationship holds, set on every claim behind one row of the relations
	 * panel (several sources can say one edge over one interval, and they move together). */
	setInterval: async ({ request, params, locals }) => {
		const { conn, world } = await requireAccess(locals, params.universe);
		const t = messages(locals.locale).entry.errors;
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

	/** LOR-1895: "Only you" on one link or fact of this entry, or its answer. */
	setOnlyYou: async ({ request, params, locals }) => {
		const { conn, world, current } = await loadEntry(locals, params.universe, params.slug);
		const data = await request.formData();
		const claimIds = data.getAll('claimId').filter((id): id is string => typeof id === 'string');
		const onlyYou = data.get('onlyYou');
		if (claimIds.length === 0 || (onlyYou !== 'true' && onlyYou !== 'false')) {
			return fail(400, { markError: messages(locals.locale).entry.errors.missingClaims });
		}
		try {
			await setLinkMark(conn, {
				universeId: world.id,
				entityId: current.id,
				claimIds,
				onlyYou: onlyYou === 'true'
			});
		} catch (err) {
			if (err instanceof ClaimNotFoundError || err instanceof ClaimDerivedError) {
				return fail(404, { markError: messages(locals.locale).entry.errors.claimNotFound });
			}
			throw err;
		}
		return { marked: claimIds };
	},

	/** LOR-1232 (B50, B54): the GM sets the entry's aliases and each one's language. The whole
	 * list arrives as one JSON field and is refused whole when it is not a list of `{ text,
	 * language }` with a language that is an interface locale or null: a token the GM could not
	 * have picked is a forged post, not a typo to normalise. */
	setAliases: async ({ request, params, locals }) => {
		const { conn, world, userId } = await requireAccess(locals, params.universe);
		const t = messages(locals.locale).entry.errors;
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
		const over = overLimit(locals.locale, MAX_NAME_CHARS, ...aliases.map((alias) => alias.text));
		if (over) return fail(400, { aliasesError: over });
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

	complete: async ({ params, locals }) => {
		const { conn, world, userId } = await requireAccess(locals, params.universe);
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
				return { completeEmpty: true, completeCharged: result.proposal.credits };
			}
			return { completed: true };
		} catch (err) {
			if (err instanceof AiDisabledError) {
				return fail(403, { completeError: messages(locals.locale).entry.complete.aiOff });
			}
			const keyFailed = ownKeyMessage(locals.locale, err);
			if (keyFailed) return fail(502, { completeError: keyFailed });
			if (err instanceof InsufficientCreditsError) {
				return fail(402, {
					completeError: messages(locals.locale).entry.errors.notEnoughCredits(
						err.required,
						err.available
					),
					outOfCredits: true
				});
			}
			if (err instanceof EntryTooLongError) {
				const completeError = messages(locals.locale).limits.tooLong(MAX_ENTRY_BODY_CHARS);
				return fail(400, { completeError });
			}
			if (err instanceof UnknownProviderError) {
				console.error(err);
				return fail(503, {
					completeError: messages(locals.locale).entry.errors.completeCannotRun
				});
			}
			throw err;
		}
	}
};
