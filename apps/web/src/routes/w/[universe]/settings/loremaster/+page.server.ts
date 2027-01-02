/**
 * The Loremaster section of the world's settings: whether it writes, how much a save may
 * propose, and the voice it answers in (#378 R3, #451 U2, C3, C10).
 */
import { fail } from '@sveltejs/kit';
import {
	eq,
	listNarrationStylePresets,
	NarrationStylePresetNotFoundError,
	readingsWaiting,
	selectUniverseNarrationStylePreset,
	upsertUniverseNarrationStyle
} from '@canonry/db';
import { narrationStyle, universe } from '@canonry/db/schema';
import {
	asksZeroRetention,
	ModelNotConfiguredError,
	modelSlug,
	ownTextKeysEnabled,
	resolveModel
} from '@canonry/ai';
import type { Db } from '@canonry/db';
import { RERANKER, SEARCH_HOST } from '#lib/ask/recipients.ts';
import { messages } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { scheduleReadingPass } from '#lib/server/jobs/index.ts';
import { priceShown, providerFor } from '#lib/server/own-key.ts';
import { providerLabel } from '#lib/providers.ts';
import { requireMember } from '../access.ts';
import type { Actions, PageServerLoad } from './$types';
import { overLimit } from '#lib/server/over-limit.ts';
import { MAX_INSTRUCTION_CHARS, MAX_NAME_CHARS } from '#lib/bounds.ts';

/** Of the search index's company and the reranker, who the model in use cannot be asked to keep
 * nothing: the gateway's own list, read for the active row. */
async function mayKeep(conn: Db): Promise<string[]> {
	const names = await Promise.all(
		(
			[
				['embedding', SEARCH_HOST],
				['rerank', RERANKER]
			] as const
		).map(async ([purpose, name]) => {
			try {
				const { provider, modelId } = await resolveModel(conn, purpose);
				return asksZeroRetention(modelSlug(provider, modelId)) ? [] : [name];
			} catch (error) {
				// No active row: nothing is sent there.
				if (error instanceof ModelNotConfiguredError) return [];
				throw error;
			}
		})
	);
	return names.flat();
}

export const load: PageServerLoad = async ({ params, locals }) => {
	const { universe: world } = await requireMember(params, locals);
	const conn = db();
	const [narrationStylePresets, ownCustomNarrationStyle] = await Promise.all([
		listNarrationStylePresets(conn, locals.locale),
		// This world's own custom voice, found by universe_id rather than by the current pointer,
		// which may name a preset: it only fills the custom card's form.
		conn
			.select({ name: narrationStyle.name, promptClause: narrationStyle.promptClause })
			.from(narrationStyle)
			.where(eq(narrationStyle.universeId, world.id))
			.limit(1)
			.then(([row]) => row)
	]);
	const answeredBy = await providerFor(conn, 'premium');
	return {
		/** Guardrail 5: who a question of theirs goes to. */
		answersProvider: answeredBy ? providerLabel(answeredBy) : null,
		mayKeep: await mayKeep(conn),
		aiEnabled: world.aiEnabled,
		ownTextKeys: ownTextKeysEnabled(),
		// LOR-1303: what switching writing back on will read, and what that costs, said beside
		// the switch before it is pressed.
		notReadYet: world.aiEnabled ? 0 : (await readingsWaiting(conn, world.id)).length,
		readingCredits: await priceShown(
			conn,
			locals.user!.id,
			'reading.extract',
			await providerFor(conn, 'cheap')
		),
		propagationCap: world.propagationCap,
		draftPrice: await priceShown(
			conn,
			locals.user!.id,
			'propagate.diff',
			await providerFor(conn, 'premium')
		),
		narrationStylePresets,
		currentNarrationStyleId: world.narrationStyleId,
		narrationStyleName: ownCustomNarrationStyle?.name ?? '',
		narrationStylePromptClause: ownCustomNarrationStyle?.promptClause ?? ''
	};
};

export const actions: Actions = {
	setAiEnabled: async ({ request, params, locals }) => {
		const access = await requireMember(params, locals);
		const conn = db();

		const form = await request.formData();
		const enabled = form.get('enabled') === 'true';
		await conn
			.update(universe)
			.set({ aiEnabled: enabled })
			.where(eq(universe.id, access.universe.id));
		// LOR-1303: what was saved while the switch was off is read in one queued pass. Readings
		// only: nothing is propagated, audited or indexed, and the queue takes them after every
		// other job.
		if (enabled) {
			const entries = await readingsWaiting(conn, access.universe.id);
			if (entries.length > 0) {
				scheduleReadingPass({
					universeId: access.universe.id,
					userId: locals.user!.id,
					locale: locals.locale,
					entries
				});
			}
		}
		return { aiEnabled: enabled };
	},

	setPropagationCap: async ({ request, params, locals }) => {
		const access = await requireMember(params, locals);
		const conn = db();

		const tCap = messages(locals.locale).universe.settings.propagationCap;
		const form = await request.formData();
		// A disabled `<input>` is never submitted, so checking "no limit" client-side is
		// enough to make `cap` absent here too - there is no state where both arrive and
		// one has to be picked over the other.
		const noLimit = form.get('noLimit') === 'true';
		let propagationCap: number | null = null;
		if (!noLimit) {
			const raw = form.get('cap');
			const parsed = typeof raw === 'string' ? Number.parseInt(raw, 10) : NaN;
			if (!Number.isInteger(parsed) || parsed < 1) {
				return fail(400, { message: tCap.invalidCapError });
			}
			propagationCap = parsed;
		}

		await conn.update(universe).set({ propagationCap }).where(eq(universe.id, access.universe.id));
		return { propagationCap };
	},

	// Issue #451, decision U2: points the universe at a shipped narration preset without
	// ever touching the preset row itself - the "Custom voice" card's own submit
	// (setNarrationStyle below) is the only action that ever writes to narration_style.
	// Choosing a voice spends nothing.
	selectNarrationStylePreset: async ({ request, params, locals }) => {
		const access = await requireMember(params, locals);
		const conn = db();

		const tNarration = messages(locals.locale).universe.settings.narration;
		const form = await request.formData();
		const presetId = form.get('presetId');
		if (typeof presetId !== 'string' || presetId.length === 0) {
			return fail(400, { narrationStyleError: tNarration.pickError });
		}

		try {
			await selectUniverseNarrationStylePreset(conn, access.universe.id, presetId);
		} catch (err) {
			if (err instanceof NarrationStylePresetNotFoundError) {
				return fail(400, { narrationStyleError: tNarration.pickError });
			}
			throw err;
		}
		return { selectedNarrationPresetId: presetId };
	},

	// Issue #451, decision U2: one `narration_style` row per universe, updated in place -
	// `upsertUniverseNarrationStyle` finds this universe's own row by `universe_id`
	// (never by `narration_style_id`, which might currently point at a preset instead)
	// and updates it, or inserts the first one and points the column at it. Replaces the
	// old `setLoremasterVoice` action - `universe.loremaster_description` is gone, moved
	// into this same table by migration 0050.
	setNarrationStyle: async ({ request, params, locals }) => {
		const access = await requireMember(params, locals);
		const conn = db();

		const tNarration = messages(locals.locale).universe.settings.narration;
		const form = await request.formData();
		const name = form.get('name');
		const promptClause = form.get('promptClause');
		if (typeof name !== 'string' || name.trim().length === 0) {
			return fail(400, { narrationStyleError: tNarration.nameRequiredError });
		}
		if (typeof promptClause !== 'string' || promptClause.trim().length === 0) {
			return fail(400, { narrationStyleError: tNarration.promptClauseRequiredError });
		}
		const over =
			overLimit(locals.locale, MAX_NAME_CHARS, name) ??
			overLimit(locals.locale, MAX_INSTRUCTION_CHARS, promptClause);
		if (over) return fail(400, { narrationStyleError: over });

		const style = await upsertUniverseNarrationStyle(conn, {
			universeId: access.universe.id,
			name: name.trim(),
			promptClause: promptClause.trim()
		});
		return { narrationStyleName: style.name, narrationStylePromptClause: style.promptClause };
	}
};
