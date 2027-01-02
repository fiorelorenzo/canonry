/**
 * The desk's sound (LOR-2283): the place's pack on the `AmbientEngine`, one button to stop it.
 * What plays is this device's own: another screen of the same evening starts nothing.
 */
import { AmbientEngine, type LayerSpec } from '#lib/components/audio/ambient-player.js';
import {
	DEFAULT_MASTER_VOLUME,
	layerPrefsOrDefault,
	loadAudioPrefs,
	saveAudioPrefs,
	type AudioPrefs
} from '#lib/components/audio/prefs.js';

const CROSSFADE_SECONDS = 4;
const STOP_FADE_SECONDS = 0.5;
const STEP = 0.2;

export class DeskSound {
	/** The place whose sound plays, `null` in silence. */
	placeId = $state<string | null>(null);
	loading = $state(false);
	failed = $state(false);
	volume = $state(DEFAULT_MASTER_VOLUME);
	layers = $state.raw<(LayerSpec & { muted: boolean; level: number })[]>([]);
	#engine: AmbientEngine | null = null;
	#prefs: AudioPrefs = { masterVolume: DEFAULT_MASTER_VOLUME, layers: {} };
	#voice: Awaited<ReturnType<AmbientEngine['playNewPack']>> | null = null;
	readonly #userId: string;
	readonly #slug: string;

	constructor(userId: string, slug: string) {
		this.#userId = userId;
		this.#slug = slug;
		if (typeof localStorage !== 'undefined') {
			this.#prefs = loadAudioPrefs(localStorage, userId);
			this.volume = this.#prefs.masterVolume;
		}
	}

	async play(placeId: string, packId: string): Promise<void> {
		this.failed = false;
		this.loading = true;
		try {
			const engine = (this.#engine ??= new AmbientEngine());
			await engine.resume();
			const response = await fetch(`/w/${this.#slug}/ambient/${packId}`);
			if (!response.ok) throw new Error(String(response.status));
			const spec = (await response.json()) as {
				id: string;
				description: string;
				layers: LayerSpec[];
			};
			const voice = this.#voice
				? await engine.crossfadeTo(spec, CROSSFADE_SECONDS)
				: await engine.playNewPack(spec);
			this.#voice = voice;
			this.layers = spec.layers.map((layer) => {
				const kept = layerPrefsOrDefault(this.#prefs, layer.id, layer.volume);
				engine.setLayerMuted(voice, layer.id, kept.muted);
				engine.setLayerVolume(voice, layer.id, kept.volume);
				return { ...layer, muted: kept.muted, level: kept.volume };
			});
			engine.setMasterVolume(this.volume);
			this.placeId = placeId;
		} catch {
			this.failed = true;
		} finally {
			this.loading = false;
		}
	}

	stop(): void {
		this.#engine?.stopWithFade(STOP_FADE_SECONDS);
		this.#voice = null;
		this.placeId = null;
		this.layers = [];
	}

	setVolume(volume: number): void {
		this.volume = Math.min(1, Math.max(0, volume));
		this.#engine?.setMasterVolume(this.volume);
		this.#keep();
	}

	step(direction: 1 | -1): void {
		this.setVolume(this.volume + direction * STEP);
	}

	setLayer(id: string, change: { muted?: boolean; level?: number }): void {
		const engine = this.#engine;
		const voice = this.#voice;
		if (!engine || !voice) return;
		this.layers = this.layers.map((layer) => {
			if (layer.id !== id) return layer;
			const next = { ...layer, ...change };
			engine.setLayerMuted(voice, id, next.muted);
			engine.setLayerVolume(voice, id, next.level);
			this.#prefs.layers[id] = { muted: next.muted, volume: next.level };
			return next;
		});
		this.#keep();
	}

	destroy(): void {
		this.#engine?.stopAll();
	}

	#keep(): void {
		this.#prefs = { masterVolume: this.volume, layers: this.#prefs.layers };
		saveAudioPrefs(localStorage, this.#userId, this.#prefs);
	}
}
