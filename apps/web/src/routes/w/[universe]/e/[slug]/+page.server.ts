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
	universeAccessBySlug,
	ClaimIntervalDuplicateError,
	ClaimIntervalInvalidError,
	ClaimIntervalSessionError,
	ClaimDerivedError,
	ClaimNotFoundError,
	markReadingWrong,
	ReadingCorrectionError,
	type Db
} from '@canonry/db';
import { renderClaimLine, renderFlagReason, renderSource } from '@canonry/canon';
import { messages } from '#lib/i18n/index.ts';
import { ownKeyMessage, priceShown, providerFor } from '#lib/server/own-key.ts';
import { ALIAS_LANGUAGE_PATTERN, type EntityAlias } from '@canonry/lang';
import { ImageModelNotConfiguredError, resolveImageModel, resolveStyle } from '@canonry/media';
import { AiDisabledError, completeEntry, semanticDiff } from '@canonry/copilot';
import { UnknownProviderError } from '@canonry/ai';
import { db } from '#lib/server/db.ts';
import { scheduleEntityIndexJob } from '#lib/server/jobs/index.ts';
import { identityGateway, modelFactory } from '#lib/server/copilot.ts';
import { stripMentionSyntax } from '#lib/markdown.ts';
import {
	changedSentencesForEntity,
	pendingUpdateProposalsForEntity,
	reviewableProposalsForEntity,
	ProposalAlreadyDecidedError,
	ProposalNotFoundError,
	rejectProposal
} from '#lib/server/proposals.ts';
import { openAuditFlagsForEntity } from '#lib/server/auditFlags.ts';
import { loadPublicEntryPage } from '#lib/server/players.ts';
import type { AuditFlagView } from '#lib/components/audit/AuditFlagsPanel.svelte';
import { requireProposalDecider } from '#lib/server/proposal-gate.ts';
import type { Actions, PageServerLoad } from './$types';

/** Null when the feature has no active image_model_config row yet - the dialog then says
 * so instead of crashing the whole entry page over a missing admin setup step (#64). */
async function modelSummary(conn: Db, feature: 'portrait' | 'variants') {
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
		// #345: the same pending proposals again, resolved and enriched, so the entry can be
		// where they are reviewed. Deliberately a second read rather than derived from the
		// line above: the marking needs only patches, the review needs every joined name,
		// diff, layout and evidence view the queue renders, and collapsing the two would
		// make the C1 marking pay for the joins it has no use for.
		reviewableProposalsForEntity(conn, world.id, current.id),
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
		entity: {
			id: current.id,
			type: current.type,
			name: current.name,
			slug: current.slug,
			aliases: current.aliases,
			body: current.body,
			// #347: `languageSource` is deliberately not here, the control that read it moved to
			// the editor. `language` is, since LOR-1232: it is what decides between two entries
			// that both go by one alias when this body's mentions are resolved.
			language: current.language,
			imagePromptModifier: current.imagePromptModifier,
			// O2 (#284): the band above the title and the Images section's "cover" badge read
			// this same field, so there is one answer to "which picture is the cover" on the
			// page. Guardrail 6 is not this loader's business - this is the GM's own surface,
			// and `/p/<slug>` resolves its own cover against visible, revealed assets only.
			coverAssetId: current.coverAssetId,
			updatedAt: current.updatedAt,
			// Issue #530 (round eighteen, GM half): `latestEntityRevelation`'s own answer,
			// passed straight through - `null`, not `undefined`, so it survives SvelteKit's
			// devalue serialization the same way every other optional field on this object
			// already does.
			revealedIn: revealedIn ?? null
		},
		mentionTargets: universeEntities,
		playersView: playersView ?? null,
		olderVersion: olderVersions[0] ?? null,
		canReveal: access.role !== 'viewer',
		proposals: {
			markedSentences,
			// #345: what the region renders, and what stays a link because it has no text yet.
			reviewable: review.reviewable,
			awaitingDiff: review.awaitingDiff
		},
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
		canWriteIntervals: access.role !== 'viewer',
		canWriteAliases: access.role !== 'viewer',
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
			canWrite: access.role !== 'viewer',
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

export const actions: Actions = {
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
