import { error, fail } from '@sveltejs/kit';
import {
	entityWithKindBySlug,
	gmMentionTargets,
	historyFor,
	firstEntityRevelation,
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
	changeLinks,
	entitiesWithKindByIds,
	entriesWriting,
	keepReadings,
	unkeepReadings,
	listRelationTypesForUniverse,
	renameEntity,
	setEntityKind,
	undoLinkChange,
	EntryChangedError,
	EntryKindUnconfirmedError,
	EntryKindFixedError,
	EntryNameTakenError,
	LinkExistsError,
	LinkRefusedError,
	LinkUndoError,
	setEntityLanguage,
	setSessionOrdinal,
	SessionNotFoundError,
	SessionOrdinalClaimBoundsError,
	SessionOrdinalInvalidError,
	SessionOrdinalTakenError,
	ProposalHasDiffError,
	entriesNotReadYet,
	entryOrigin,
	endedEntries,
	rejectedNames,
	answerEnding,
	answeredEndings,
	endingKey,
	type RelationView
} from '@canonry/db';
import { isLocale, messages, toLocale } from '#lib/i18n/index.ts';
import { ownKeyMessage, priceShown, providerFor } from '#lib/server/own-key.ts';
import {
	ALIAS_LANGUAGE_PATTERN,
	mentionKey,
	mentionNames,
	type EntityAlias,
	playerAddress
} from '@canonry/lang';
import { buildNameIndex } from '#lib/components/entry/live-links.ts';
import { entriesBySlug, entriesCiting, plainNamesIn } from '#lib/server/entry-mentions.ts';
import { kindCatalogueFor, rootKindsBySlug } from '#lib/server/kinds.ts';
import { newEntryName } from '../../entries/new/name.ts';
import { pictureOffer } from '#lib/server/picture-offer.ts';
import { asUuid } from '#lib/server/uuid.ts';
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
import { fenceWritten, plainWords } from '@canonry/lang';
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
import {
	loadPublicEntryPage,
	publicMentionTargetsFrom,
	targetsNamed
} from '#lib/server/players.ts';
import type { Actions, PageServerLoad } from './$types';
import { entryOverLimit, overLimit } from '#lib/server/over-limit.ts';
import { MAX_ENTRY_BODY_CHARS, MAX_NAME_CHARS } from '#lib/bounds.ts';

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
		completePrice,
		pendingProposals,
		review,
		picture,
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
		// Round fifteen T1 (#428): the complete control's tooltip states its own cost (G11): what
		// the `complete` action will charge this user for `entry.complete`, which is nothing on
		// their own key.
		providerFor(conn, 'premium').then((provider) =>
			priceShown(conn, locals.user!.id, 'entry.complete', provider)
		),
		pendingUpdateProposalsForEntity(conn, world.id, current.id),
		// LOR-1594: the pane's change review.
		entryReview(conn, world.id, current, locals.user.id, locals.locale),
		pictureOffer(conn, locals.user.id),
		openAuditFlagsForEntity(conn, world.id, current.id),
		// Issue #530 (round eighteen, GM half): "which session was this revealed in, and
		// when" - the aside's own one-liner (S5), not the prose. `undefined` when this
		// entity has no confirmed 'entity' revelation at all, which the page below reads
		// as "not yet revealed".
		firstEntityRevelation(conn, current.id),
		// LOR-1234: the sessions an interval can start or end at, in table order, for the
		// relations panel's form.
		sessionsForUniverse(conn, world.id),
		// LOR-1581: the "Players view" is `/p`'s own page, loaded by `/p`'s own loader.
		loadPublicEntryPage(
			conn,
			world.id,
			world.slug,
			playerAddress(current.name, current.id),
			locals.locale
		),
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
		kept: f.kept,
		sourceEntry:
			f.sourceEntry.id === current.id
				? null
				: { name: f.sourceEntry.name, slug: f.sourceEntry.slug },
		// A quoted excerpt is read as prose, not rendered as markdown, so `[[Name]]` reduces
		// to `Name` here; the stored span itself (used for the in-body highlight) is untouched.
		sourceExcerpt: plainWords(f.sourceExcerpt)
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

	const verbs = (await listRelationTypesForUniverse(conn, world.id))
		.filter((type) => type.objectKind === 'entity')
		.map(({ id, universeId, key, label, inverseLabel, labels, symmetric, ...ends }) => ({
			id,
			own: universeId !== null,
			key,
			label,
			inverseLabel,
			labels,
			symmetric,
			allowedFrom: ends.allowedFrom,
			allowedTo: ends.allowedTo
		}));

	// C9 = B, #55: the badge's count and the aside's list read the same flags.
	const auditFlags = openFlags.map((flag) => flagView(flag, locals.locale));
	// LOR-2263: a name the text writes without `[[ ]]` is a link too, and an entry says where
	// else it is named.
	const nameIndex = buildNameIndex(universeEntities);
	const citedIn = await entriesCiting(conn, world.id, current, universeEntities, nameIndex);
	// LOR-1994: the names the page's text and new names use; writing fetches the rest.
	const named = targetsNamed(universeEntities, [
		...mentionNames(current.body),
		...plainNamesIn(current.body, nameIndex),
		...review.newNames.map((name) => name.name)
	]);
	const kindOf = await rootKindsBySlug(conn, world.id, [
		...named.map((target) => target.slug),
		...citedIn.map((entry) => entry.slug)
	]);
	// The map draws a name as a line too, so that it agrees with "Citata in".
	const namedHere = await entriesBySlug(
		conn,
		world.id,
		named.map((target) => target.slug).filter((slug) => slug !== current.slug)
	);
	// One that both names and is named says the entry names it.
	const mentions = new Map(
		[
			...citedIn.map((entry) => ({ ...entry, cites: false })),
			...namedHere.map((entry) => ({ ...entry, cites: true }))
		].map(({ id, name, slug, type, cites }) => [id, { id, name, slug, type, cites }])
	);
	// Guardrail 3: an entry made from a name in a text says which sentence it came from.
	const origin = await entryOrigin(conn, world.id, current.id);
	// LOR-1317: what is over by the session this text is of, and the names that are no entries.
	const [ended, notEntries, fine] = await Promise.all([
		endedEntries(conn, {
			universeId: world.id,
			except: current.id,
			session: current.sessionOrdinal
		}),
		rejectedNames(conn, world.id),
		answeredEndings(conn, current.id)
	]);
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
		citedIn: citedIn.map((entry) => ({ ...entry, root: kindOf.get(entry.slug)! })),
		mentions: [...mentions.values()],
		ended: ended.map((each) => ({
			...each,
			/** The GM said it is fine that this entry names it. */
			fine: fine.has(endingKey(each.entityId, each.value)),
			quote: each.quote === null ? null : plainWords(each.quote)
		})),
		notEntries,
		origin: origin && { ...origin, quote: plainWords(origin.quote) },
		// LOR-2263: what a link added by hand may say.
		verbs,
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
			// O2 (#284): the band above the title and the Images section's "cover" badge read
			// this same field, so there is one answer to "which picture is the cover" on the
			// page. Guardrail 6 is not this loader's business - this is the GM's own surface,
			// and `/p/<slug>` resolves its own cover against visible, revealed assets only.
			coverAssetId: current.coverAssetId,
			visibility: current.visibility,
			updatedAt: current.updatedAt,
			// Issue #530 (round eighteen, GM half): `firstEntityRevelation`'s own answer,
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
		// spends it (G11), the same shape `media.picture.price` already gives
		// `ImagePicker`'s own draw button.
		complete: {
			price: completePrice,
			/** Past the free ones, a draft that finds nothing costs the price too. */
			emptyIsFree: await emptyCompletionIsFree(conn, locals.user!.id)
		},
		// A link that holds both ways is derived back from its other end, which says nothing the
		// written row does not (LOR-2263).
		relations: relations
			.filter((relation) => !echoes(relation, relations, verbs))
			.map((relation) => ({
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
			picture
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

/** Whether a derived row of a link that holds both ways says what a written row already does. */
function echoes(
	row: RelationView,
	rows: readonly RelationView[],
	verbs: readonly { key: string; symmetric: boolean }[]
): boolean {
	return (
		row.derived &&
		verbs.some((verb) => verb.key === row.key && verb.symmetric) &&
		rows.some(
			(written) =>
				!written.derived &&
				written.key === row.key &&
				written.other.id === row.other.id &&
				written.validFrom === row.validFrom &&
				written.validTo === row.validTo
		)
	);
}

/** The other names a form posted as one JSON field, refused whole when it is not a list of
 * `{ text, language }` with a language that is a subtag or null: a token the GM could not have
 * picked is a forged post, not a typo to normalise. */
function postedAliases(
	locale: App.Locals['locale'],
	raw: FormDataEntryValue | null
): { aliases: EntityAlias[] } | { refused: string } {
	const t = messages(locale).entry.errors;
	let parsed: unknown;
	try {
		parsed = JSON.parse(typeof raw === 'string' ? raw : '');
	} catch {
		return { refused: t.aliasesInvalid };
	}
	if (!Array.isArray(parsed)) return { refused: t.aliasesInvalid };
	const aliases: EntityAlias[] = [];
	for (const item of parsed) {
		const { text, language } = (item ?? {}) as { text?: unknown; language?: unknown };
		if (typeof text !== 'string' || (language !== null && typeof language !== 'string'))
			return { refused: t.aliasesInvalid };
		// The editor offers the interface locales, but a subtag that arrived another way (an
		// import's `alias_languages`) is as valid, and refusing the whole save for it would
		// make the GM delete it to change anything else.
		if (language !== null && !ALIAS_LANGUAGE_PATTERN.test(language))
			return { refused: t.aliasLanguageUnknown(language) };
		aliases.push({ text, language });
	}
	const over = overLimit(locale, MAX_NAME_CHARS, ...aliases.map((alias) => alias.text));
	return over ? { refused: over } : { aliases };
}

/** The entry's own point in the index embeds its name, kind and other names (#703), so a change
 * of any is a reason to embed it again. No body moved: propagation and audit have nothing to
 * run on. */
function reindex(
	universeId: string,
	entry: { id: string; name: string },
	userId: string,
	locale: App.Locals['locale']
): void {
	scheduleEntityIndexJob({
		universeId,
		entityId: entry.id,
		entityName: entry.name,
		userId,
		locale
	});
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

	/** LOR-2288: puts each sentence written as a secret in a secret block where it stands. Only
	 * this press rewrites the GM's text; the answer holds what it replaced, for Undo. */
	hideWritten: async ({ params, locals }) => {
		const { conn, world, current, userId } = await loadEntry(locals, params.universe, params.slug);
		const body = fenceWritten(current.body);
		if (body === current.body) return fail(409, { hidden: false });
		const history = await historyFor(conn, current.id);
		try {
			await writeEntryText(conn, {
				universeId: world.id,
				entry: current,
				parentRevisionId: history[0]?.id,
				body,
				base: current.body,
				userId,
				locale: locals.locale
			});
		} catch (err) {
			if (err instanceof EntityBodyChangedError) return fail(409, { hidden: false });
			throw err;
		}
		return { before: current.body };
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

	/** LOR-2260: "that is fine" to a warning that the text names an entry that is over, and its
	 * way back. */
	answerEnding: async ({ request, params, locals }) => {
		const { conn, world, current, userId } = await loadEntry(locals, params.universe, params.slug);
		const form = await request.formData();
		const endedEntityId = asUuid(form.get('entityId'));
		const value = form.get('value');
		const refused = () =>
			fail(400, { endingError: messages(locals.locale).proposals.errors.proposalNotFound });
		if (!endedEntityId || typeof value !== 'string' || !value) return refused();
		const answered = await answerEnding(conn, {
			universeId: world.id,
			entityId: current.id,
			endedEntityId,
			value,
			userId,
			fine: form.get('fine') !== 'false'
		});
		return answered ? { answeredEnding: true } : refused();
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

	/** LOR-1232 (B50, B54): the GM sets the entry's aliases and each one's language. */
	setAliases: async ({ request, params, locals }) => {
		const { conn, world, current, userId } = await loadEntry(locals, params.universe, params.slug);
		const posted = postedAliases(locals.locale, (await request.formData()).get('aliases'));
		if ('refused' in posted) return fail(400, { aliasesError: posted.refused });
		await setEntityAliases(conn, {
			universeId: world.id,
			entityId: current.id,
			aliases: posted.aliases,
			authorUserId: userId
		});
		reindex(world.id, current, userId, locals.locale);
		return { aliasesSaved: true };
	},

	/** LOR-2263: the entry under another name, held to the rule a new one is. The address stays.
	 * `aliases` and `after` are an undo's: the other names as they were, and the revision it takes
	 * back. */
	rename: async ({ request, params, locals }) => {
		const { conn, world, current, userId } = await loadEntry(locals, params.universe, params.slug);
		const t = messages(locals.locale);
		const data = await request.formData();
		const name = newEntryName(data.get('name'));
		if (!name) return fail(400, { nameError: t.universe.index.newEntry.nameRequiredError });
		const over = overLimit(locals.locale, MAX_NAME_CHARS, name);
		if (over) return fail(400, { nameError: over });
		const posted = data.has('aliases')
			? postedAliases(locals.locale, data.get('aliases'))
			: undefined;
		if (posted && 'refused' in posted) return fail(400, { nameError: posted.refused });
		const after = data.get('after');
		try {
			const renamed = await renameEntity(conn, {
				universeId: world.id,
				entityId: current.id,
				name,
				aliases: posted?.aliases,
				after: typeof after === 'string' ? after : undefined,
				authorUserId: userId
			});
			if (renamed?.revisionId) reindex(world.id, { id: current.id, name }, userId, locals.locale);
			return { renamed };
		} catch (err) {
			if (err instanceof EntryNameTakenError) {
				return fail(409, {
					nameError: t.universe.index.newEntry.exists(err.existing.name),
					existing: err.existing
				});
			}
			if (err instanceof EntryChangedError) {
				return fail(409, { nameError: t.entry.identity.changed });
			}
			throw err;
		}
	},

	/** LOR-2263: puts back another name that was taken away, over the names as they are now. */
	restoreName: async ({ request, params, locals }) => {
		const { conn, world, current, userId } = await loadEntry(locals, params.universe, params.slug);
		const posted = postedAliases(locals.locale, (await request.formData()).get('aliases'));
		if ('refused' in posted) return fail(400, { nameError: posted.refused });
		await setEntityAliases(conn, {
			universeId: world.id,
			entityId: current.id,
			aliases: (now) => [...posted.aliases, ...now],
			authorUserId: userId
		});
		reindex(world.id, current, userId, locals.locale);
		return { restored: true };
	},

	/** LOR-2263: one of the other names goes, and the answer says which entries still write it. */
	forgetName: async ({ request, params, locals }) => {
		const { conn, world, current, userId } = await loadEntry(locals, params.universe, params.slug);
		const name = newEntryName((await request.formData()).get('name'));
		const key = mentionKey(name);
		const dropped = current.aliases.filter((alias) => mentionKey(alias.text) === key);
		await setEntityAliases(conn, {
			universeId: world.id,
			entityId: current.id,
			aliases: (now) => now.filter((alias) => mentionKey(alias.text) !== key),
			authorUserId: userId
		});
		reindex(world.id, current, userId, locals.locale);
		const writing = await entitiesWithKindByIds(
			conn,
			await entriesWriting(conn, world.id, [name], current.id)
		);
		return {
			dropped,
			writers: writing.map((entry) => ({ name: entry.name, slug: entry.slug }))
		};
	},

	/** LOR-2263: the entry as another kind. Claims the new kind does not admit are answered back
	 * first, and nothing changes until `confirm` names them. */
	setKind: async ({ request, params, locals }) => {
		const { conn, world, current, userId } = await loadEntry(locals, params.universe, params.slug);
		const t = messages(locals.locale).entry.identity;
		const data = await request.formData();
		const kind = data.get('kind');
		const kinds = await kindCatalogueFor(conn, world.id, locals.locale);
		if (typeof kind !== 'string' || !kinds.isBrowsable(kind)) {
			return fail(400, { kindError: t.kindRefused });
		}
		const confirm = data.getAll('confirm').filter((id): id is string => typeof id === 'string');
		const after = data.get('after');
		try {
			const changed = await setEntityKind(conn, {
				universeId: world.id,
				entityId: current.id,
				kind,
				accepted: confirm[0] === 'all' ? 'all' : confirm,
				after: typeof after === 'string' ? after : undefined
			});
			reindex(world.id, current, userId, locals.locale);
			return { kindWas: changed!.from, stamp: changed!.stamp };
		} catch (err) {
			if (err instanceof EntryKindUnconfirmedError) return fail(409, { misfits: err.misfits });
			if (err instanceof EntryKindFixedError) return fail(400, { kindError: t.kindRefused });
			if (err instanceof EntryChangedError) return fail(409, { kindError: t.changed });
			throw err;
		}
	},

	/** LOR-2263: links taken out, one added by hand, or both at once, which is a correction. */
	changeLinks: async ({ request, params, locals }) => {
		const { conn, world, current, userId } = await loadEntry(locals, params.universe, params.slug);
		const t = messages(locals.locale).entry.links;
		const data = await request.formData();
		const remove = data.getAll('claimId').filter((id): id is string => typeof id === 'string');
		let add;
		if (data.has('verb')) {
			const [predicateId, direction] = String(data.get('verb')).split(':');
			const slug = data.get('other');
			const other =
				typeof slug === 'string' ? await entityWithKindBySlug(conn, world.id, slug) : undefined;
			if (!predicateId || (direction !== 'from' && direction !== 'to') || !other) {
				return fail(400, { linkError: t.incomplete });
			}
			const onlyYou = data.get('onlyYou') === 'true';
			add = { predicateId, direction, otherId: other.id, onlyYou } as const;
		} else if (remove.length === 0) {
			return fail(400, { linkError: t.incomplete });
		}
		try {
			return {
				links: await changeLinks(conn, {
					universeId: world.id,
					entityId: current.id,
					remove,
					add,
					userId
				})
			};
		} catch (err) {
			if (err instanceof LinkExistsError) return fail(409, { linkError: t.exists });
			if (err instanceof LinkRefusedError) return fail(400, { linkError: t.refused });
			if (err instanceof ClaimNotFoundError || err instanceof ClaimDerivedError) {
				return fail(409, { linkError: messages(locals.locale).entry.errors.claimNotFound });
			}
			throw err;
		}
	},

	/** LOR-2277: "Right" on what was read: rules may build on it from here. */
	keepRead: async ({ request, params, locals }) => {
		const { conn, world } = await loadEntry(locals, params.universe, params.slug);
		const data = await request.formData();
		const ids = data.getAll('claimId').filter((id): id is string => typeof id === 'string');
		return { kept: await keepReadings(conn, world.id, ids) };
	},

	/** "Right" undone. */
	unkeepRead: async ({ request, params, locals }) => {
		const { conn, world } = await loadEntry(locals, params.universe, params.slug);
		const data = await request.formData();
		const ids = data.getAll('claimId').filter((id): id is string => typeof id === 'string');
		await unkeepReadings(conn, world.id, ids);
		return {};
	},

	/** LOR-2263: takes back what `changeLinks` answered. */
	undoLinks: async ({ request, params, locals }) => {
		const { conn, world, current } = await loadEntry(locals, params.universe, params.slug);
		const t = messages(locals.locale).entry.links;
		const data = await request.formData();
		const added = data.get('added');
		try {
			await undoLinkChange(conn, {
				universeId: world.id,
				entityId: current.id,
				removed: data.getAll('removed').filter((id): id is string => typeof id === 'string'),
				added: typeof added === 'string' ? added : null
			});
		} catch (err) {
			if (err instanceof LinkUndoError) return fail(409, { linkError: t.undoRefused[err.code] });
			throw err;
		}
		return { undone: true };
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
					completeError: messages(locals.locale).entry.errors.notEnoughCredits,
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
