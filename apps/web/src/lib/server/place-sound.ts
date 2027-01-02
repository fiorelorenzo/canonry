/**
 * LOR-72: the ambient sound of the place the party is at, made when the GM presses the button
 * on the table screen and at no other time. It is not preparation: nothing here runs ahead of
 * the GM, and nothing is charged to the preparation line.
 *
 * The layers are picked once and written down before any is made. Each sound joins the place's
 * pack as soon as it is stored and before it is charged, so a restart or a failed layer keeps
 * what was made, and the next press makes only the missing ones. `generateAmbientPack` holds
 * the price of every sound to be made before the first and releases what was not charged.
 */
import { randomUUID } from 'node:crypto';
import { priceForUser, resolveModel } from '@canonry/ai';
import {
	availableCredits,
	latestArtifact,
	putArtifact,
	updateArtifact,
	type Db
} from '@canonry/db';
import {
	AMBIENT_LAYER_OPERATION,
	AMBIENT_MAX_LAYERS,
	ELEVENLABS_PROVIDER,
	FakeEmbeddingProvider,
	generateAmbientPack,
	parseAmbientLayers
} from '@canonry/media';
import { LOCALE_NAMES, plainWords, type Locale } from '@canonry/lang';
import { isAmbientPackPayload } from '#lib/server/ambient-pack.ts';
import { identityGateway, modelFactory, useDevMockModel } from '#lib/server/copilot.ts';
import {
	audioProvider,
	embeddingProviderFor,
	mediaStorage,
	similarityDeps
} from '#lib/server/media.ts';

/** What of an entry's text picks its sounds; the rest adds cost and no sound. */
const MAX_SCENE_CHARS = 4000;

/** The places a sound is being made for right now. One web process serves a stack, so this is
 * what makes a second press wait for the first instead of paying twice. */
const running = new Set<string>();

export type PlaceSoundOutcome =
	| { status: 'running' }
	/** Not even one sound can be paid for, and nothing was asked of a model. */
	| { status: 'short'; credits: number }
	| { status: 'ready'; failed: number };

export async function createPlaceSound(
	conn: Db,
	input: {
		universe: { id: string; aiEnabled: boolean };
		userId: string;
		placeId: string;
		/** The interface's, which the sounds are named in. */
		locale: Locale;
	}
): Promise<PlaceSoundOutcome> {
	const { universe, userId, placeId, locale } = input;
	const key = `${universe.id}:${placeId}`;
	if (running.has(key)) return { status: 'running' };
	running.add(key);
	try {
		const universeId = universe.id;
		const slot = { universeId, kind: 'ambient_pack' as const, subjectEntityId: placeId };
		const existing = await latestArtifact(conn, slot);
		const started =
			existing && isAmbientPackPayload(existing.payload)
				? { id: existing.id, credits: existing.credits, payload: existing.payload }
				: null;
		// A screen drawn before the sound was whole: nothing is made or paid a second time.
		if (started && !started.payload.missing?.length) return { status: 'ready', failed: 0 };

		const place = await conn.query.entity.findFirst({
			where: (entity, { and, eq }) =>
				and(eq(entity.id, placeId), eq(entity.universeId, universeId)),
			columns: { name: true, body: true }
		});
		if (!place) throw new Error(`createPlaceSound: no place "${placeId}" in this universe`);
		const cheap = await resolveModel(conn, 'cheap');
		const languageModel = () => identityGateway(modelFactory(cheap));

		let pack = started;
		if (!pack) {
			// Which sounds can be reused is only known once the entry was read, so reading it
			// takes the price of at least one.
			const { credits } = await priceForUser(
				conn,
				userId,
				AMBIENT_LAYER_OPERATION,
				ELEVENLABS_PROVIDER
			);
			if (credits > 0 && (await availableCredits(conn, userId)) < credits) {
				return { status: 'short', credits };
			}
			// The players hear it, so nothing of a secret goes into it.
			const scene = `${place.name}\n\n${plainWords(place.body, { players: true })}`;
			const missing = await parseAmbientLayers({
				db: conn,
				languageModel,
				description: scene.slice(0, MAX_SCENE_CHARS),
				userId,
				universeId,
				nameLanguage: LOCALE_NAMES[locale],
				maxLayers: AMBIENT_MAX_LAYERS
			});
			// The table shows the description: the place's name, not the text it was made from.
			const payload = { description: place.name, layers: [], missing };
			const row = await putArtifact(conn, {
				...slot,
				payload,
				fingerprint: randomUUID(),
				credits: 0
			});
			pack = { id: row.id, credits: 0, payload };
		}

		const { id, payload } = pack;
		let { credits } = pack;
		let { layers } = payload;
		let missing = payload.missing ?? [];
		const similarity = await similarityDeps();
		const result = await generateAmbientPack({
			db: conn,
			audio: audioProvider(),
			embeddings: useDevMockModel
				? new FakeEmbeddingProvider(similarity.vectorSize)
				: embeddingProviderFor(userId, universeId),
			storage: mediaStorage(),
			similarity,
			languageModel,
			universeId,
			aiEnabled: universe.aiEnabled,
			userId,
			description: payload.description,
			activePack: null,
			layers: missing,
			onLayer: async (made, planned) => {
				const next = {
					description: payload.description,
					layers: [...layers, made],
					missing: missing.filter((layer) => layer !== planned)
				};
				await updateArtifact(conn, id, { payload: next, credits: credits + made.credits });
				({ layers, missing } = next);
				credits += made.credits;
			}
		});
		return { status: 'ready', failed: result.failed };
	} finally {
		running.delete(key);
	}
}
