<script lang="ts">
	/**
	 * Issue #69's client player, mounted at table mode's `#table-ambient-slot`
	 * (`w/[universe]/table/+page.svelte`, agreed with the table agent). `pack` is the
	 * declared place's current `ambient_pack` summary from
	 * `w/[universe]/table/+layout.server.ts` - reactive to it, not owning it: when the
	 * GM declares a new place, `pack.id` changes and this component crossfades to it on
	 * its own, which is SPEC.md §8's "the GM commands, the system anticipates" applied to
	 * sound. `null` means the declared place has no sound yet. `offer` is then what the GM
	 * can make it for (LOR-72): the button states the credits before anything runs, and
	 * nothing is ever made without it. Without an offer (generation off) it is a quiet fact.
	 *
	 * Everything below `AudioContext` creation lives in `ambient-player.ts`; this file
	 * owns the UI, the localStorage preferences (`prefs.ts`) and reacting to prop
	 * changes. `window.__ambientEngine` is a deliberate escape hatch for issue #69's own
	 * verification method - reading the live Web Audio graph back with `tab.evaluate` -
	 * and touches nothing this component does not already expose through its own state.
	 */
	import OutOfCredits from '#lib/components/credits/OutOfCredits.svelte';
	import { refreshCredits } from '#lib/components/credits/refresh.ts';
	import Cost from '#lib/components/credits/Cost.svelte';
	import { onDestroy, onMount } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import Volume2Icon from '@lucide/svelte/icons/volume-2';
	import VolumeXIcon from '@lucide/svelte/icons/volume-x';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { keyboardScrollable } from '#lib/utils/keyboard-scrollable.js';
	import {
		AmbientEngine,
		type LayerSpec,
		type PackSpec,
		type PackVoice
	} from './ambient-player.js';
	import {
		DEFAULT_MASTER_VOLUME,
		layerPrefsOrDefault,
		loadAudioPrefs,
		saveAudioPrefs,
		type AudioPrefs
	} from './prefs.js';

	interface PackSummary {
		id: string;
		description: string;
		layerCount: number;
		/** LOR-1795: the pack is for a place that keeps something off the screen, so none of
		 * its words are shown. */
		quiet?: boolean;
	}

	let {
		universeSlug,
		userId,
		pack,
		offer,
		placeId,
		locale
	}: {
		universeSlug: string;
		userId: string;
		pack: PackSummary | null;
		/** How many sounds at most, and the credits each new one costs (0 on the GM's own key). */
		offer: { sounds: number; perSound: number } | null;
		placeId: string | null;
		locale: Locale;
	} = $props();

	const t = $derived(messages(locale).table.ambientPlayer);

	const DEFAULT_CROSSFADE_SECONDS = 4;
	const STOP_FADE_SECONDS = 0.5;
	const DIAGNOSTICS_REFRESH_MS = 500;

	let engine: AmbientEngine | null = null;
	let started = $state(false);
	let loading = $state(false);
	let error = $state<string | null>(null);
	let contextState = $state<AudioContextState | 'unstarted'>('unstarted');
	// The pack and how many sounds it had when loaded: one completed since is loaded again.
	let currentPack = $state<string | null>(null);
	let currentDescription = $state<string | null>(null);
	let activeLayers = $state<LayerSpec[]>([]);
	let loadErrors = $state<Array<{ layerId: string; message: string }>>([]);
	let crossfadeSeconds = $state(DEFAULT_CROSSFADE_SECONDS);
	let showDiagnostics = $state(false);
	let diagnosticsTick = $state(0);
	// Each is about one place, so a screen that has moved on shows none of it.
	let creatingFor = $state<string | null>(null);
	let createProblem = $state<{ placeId: string; message: string; short?: boolean } | null>(null);
	let partlyMade = $state<{ placeId: string; failed: number } | null>(null);

	async function create(): Promise<void> {
		const place = placeId;
		if (!place || creatingFor === place) return;
		creatingFor = place;
		createProblem = null;
		partlyMade = null;
		try {
			const response = await fetch(`/w/${universeSlug}/table/sound`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ placeEntityId: place })
			});
			const body = (await response.json().catch(() => null)) as {
				failed?: number;
				message?: string;
			} | null;
			if (!response.ok)
				createProblem = {
					placeId: place,
					message: body?.message ?? t.createFailed,
					short: response.status === 402
				};
			else if (body?.failed) partlyMade = { placeId: place, failed: body.failed };
			// A press that failed part way still leaves the sounds it made.
			await refreshAll();
		} catch {
			createProblem = { placeId: place, message: t.createFailed };
		} finally {
			if (creatingFor === place) creatingFor = null;
			void refreshCredits();
		}
	}

	let prefs: AudioPrefs = { masterVolume: DEFAULT_MASTER_VOLUME, layers: {} };
	let masterVolume = $state(DEFAULT_MASTER_VOLUME);
	let layerVolumes = $state<Record<string, { muted: boolean; volume: number }>>({});
	let activeVoice: PackVoice | null = null;

	function persistPrefs(): void {
		prefs = { masterVolume, layers: layerVolumes };
		saveAudioPrefs(window.localStorage, userId, prefs);
	}

	onMount(() => {
		prefs = loadAudioPrefs(window.localStorage, userId);
		masterVolume = prefs.masterVolume;
		layerVolumes = { ...prefs.layers };

		const diagnosticsTimer = window.setInterval(() => {
			diagnosticsTick++;
			if (engine) contextState = engine.contextState;
		}, DIAGNOSTICS_REFRESH_MS);
		return () => window.clearInterval(diagnosticsTimer);
	});

	onDestroy(() => {
		engine?.stopAll();
		if (
			typeof window !== 'undefined' &&
			(window as unknown as Record<string, unknown>).__ambientEngine === engine
		) {
			delete (window as unknown as Record<string, unknown>).__ambientEngine;
		}
	});

	async function fetchPackSpec(id: string): Promise<PackSpec> {
		const response = await fetch(`/w/${universeSlug}/ambient/${id}`);
		if (!response.ok) throw new Error(t.couldNotLoadPack(response.status));
		const body = (await response.json()) as {
			id: string;
			description: string;
			layers: LayerSpec[];
		};
		return { id: body.id, description: body.description, layers: body.layers };
	}

	function applyStoredPrefs(voice: PackVoice): void {
		if (!engine) return;
		for (const layer of voice.layers) {
			const layerPrefs = layerPrefsOrDefault(prefs, layer.spec.id, layer.spec.volume);
			layerVolumes[layer.spec.id] = layerPrefs;
			engine.setLayerMuted(voice, layer.spec.id, layerPrefs.muted);
			engine.setLayerVolume(voice, layer.spec.id, layerPrefs.volume);
		}
		engine.setMasterVolume(masterVolume);
	}

	async function start(): Promise<void> {
		if (!pack || loading) return;
		error = null;
		loading = true;
		try {
			engine ??= new AmbientEngine();
			(window as unknown as Record<string, unknown>).__ambientEngine = engine;
			await engine.resume();
			contextState = engine.contextState;

			const spec = await fetchPackSpec(pack.id);
			const voice = await engine.playNewPack(spec);
			applyStoredPrefs(voice);

			activeVoice = voice;
			currentPack = `${spec.id}:${spec.layers.length}`;
			currentDescription = spec.description;
			activeLayers = spec.layers;
			loadErrors = voice.loadErrors;
			started = true;
		} catch (err) {
			error = err instanceof Error ? err.message : t.couldNotStart;
		} finally {
			loading = false;
		}
	}

	/** Back to the Play button: declaring another place starts nothing until it is pressed. */
	function stop(): void {
		engine?.stopWithFade(STOP_FADE_SECONDS);
		started = false;
		activeVoice = null;
		currentPack = null;
		activeLayers = [];
		loadErrors = [];
		showDiagnostics = false;
	}

	async function crossfadeToPack(id: string): Promise<void> {
		if (!engine || loading) return;
		error = null;
		loading = true;
		try {
			const spec = await fetchPackSpec(id);
			const voice = await engine.crossfadeTo(spec, crossfadeSeconds);
			applyStoredPrefs(voice);

			activeVoice = voice;
			currentPack = `${spec.id}:${spec.layers.length}`;
			currentDescription = spec.description;
			activeLayers = spec.layers;
			loadErrors = voice.loadErrors;
		} catch (err) {
			error = err instanceof Error ? err.message : t.crossfadeFailed;
		} finally {
			loading = false;
		}
	}

	// Reacts to the GM declaring a new place: `pack` is owned by the caller, this only
	// watches it. Nothing runs before `start()` has been clicked once - autoplay stays
	// blocked until the explicit user gesture issue #69 requires.
	$effect(() => {
		const next = pack ? `${pack.id}:${pack.layerCount}` : null;
		if (!started || loading) return;
		if (pack && next !== currentPack) {
			crossfadeToPack(pack.id);
		} else if (!pack && currentPack) {
			currentPack = null;
			currentDescription = null;
			activeLayers = [];
			engine?.stopWithFade(crossfadeSeconds);
		}
	});

	async function resumeAudio(): Promise<void> {
		if (!engine) return;
		await engine.resume();
		contextState = engine.contextState;
	}

	function toggleMute(layerId: string): void {
		if (!engine || !activeVoice) return;
		const current = layerVolumes[layerId] ?? { muted: false, volume: 0.5 };
		const next = { ...current, muted: !current.muted };
		layerVolumes[layerId] = next;
		engine.setLayerMuted(activeVoice, layerId, next.muted);
		persistPrefs();
	}

	function setLayerVolume(layerId: string, volume: number): void {
		if (!engine || !activeVoice) return;
		const current = layerVolumes[layerId] ?? { muted: false, volume };
		const next = { ...current, volume };
		layerVolumes[layerId] = next;
		engine.setLayerVolume(activeVoice, layerId, volume);
		persistPrefs();
	}

	function setMaster(volume: number): void {
		masterVolume = volume;
		engine?.setMasterVolume(volume);
		persistPrefs();
	}

	const diagnostics = $derived.by(() => {
		void diagnosticsTick;
		return engine?.snapshot() ?? null;
	});
</script>

{#snippet createButton(label: string, credits: number)}
	<Button
		type="button"
		class="mt-2 h-auto min-h-11 py-2 whitespace-normal"
		onclick={create}
		busy={creatingFor === placeId}
		busyLabel={t.creating}
	>
		{label}
		{#if credits > 0}
			<Cost {credits} upTo what={messages(locale).credits.paid.sound} />
		{/if}
	</Button>
	{#if createProblem && createProblem.placeId === placeId && createProblem.short}
		<div class="mt-2">
			<OutOfCredits title={createProblem.message} cost={credits} upTo />
		</div>
	{:else if createProblem && createProblem.placeId === placeId}
		<Notice tone="danger" class="mt-2" role="alert">{createProblem.message}</Notice>
	{/if}
{/snippet}

<div class="rounded-surface bg-panel p-4" data-testid="ambient-player">
	<div class="flex items-center justify-between gap-2">
		<h3 class="text-title font-semibold text-ink">{t.heading}</h3>
		{#if started}
			<Button
				type="button"
				variant="link"
				size="sm"
				class="min-h-11 p-0 text-muted hover:text-ink"
				onclick={() => (showDiagnostics = !showDiagnostics)}
			>
				{showDiagnostics ? t.hideAudioGraph : t.showAudioGraph}
			</Button>
		{/if}
	</div>

	{#if partlyMade && partlyMade.placeId === placeId && pack}
		<p class="mt-2 text-body text-ink-2" role="status">{t.someFailed(partlyMade.failed)}</p>
	{/if}

	{#if !pack}
		{#if offer}
			<p class="mt-2 text-body text-ink-2">{t.notYet}</p>
			<p class="mt-1 text-meta text-muted">{t.explain(offer.sounds, offer.perSound)}</p>
			{@render createButton(t.create, offer.sounds * offer.perSound)}
		{:else}
			<p class="mt-2 text-body text-muted">{t.noSound}</p>
		{/if}
	{:else if !started}
		{#if pack.description}
			<p class="mt-2 text-body text-ink-2">{pack.description}</p>
		{/if}
		<p class="text-meta text-muted">{t.layerSummary(pack.layerCount)}</p>
		<Button type="button" class="mt-2 h-11" onclick={start} busy={loading} busyLabel={t.starting}>
			{t.play}
		</Button>
	{:else}
		{#if contextState === 'suspended'}
			<p class="mt-2 rounded-lg bg-panel-2 px-3 py-2 text-body text-ink-2">
				{t.audioPausedByBrowser}
				<Button
					type="button"
					variant="link"
					size="sm"
					class="ml-1 min-h-11 p-0"
					onclick={resumeAudio}
				>
					{t.enableAudio}
				</Button>
			</p>
		{/if}

		{#if !pack?.quiet}
			<p class="mt-2 text-body text-ink-2">{currentDescription}</p>
		{/if}

		{#if loadErrors.length > 0}
			<p class="mt-1 text-meta text-danger">
				{t.layersFailedToLoad(loadErrors.length)}
			</p>
		{/if}

		<Button
			type="button"
			variant="secondary"
			class="mt-2 h-11"
			disabled={loading}
			onclick={stop}
			data-testid="ambient-stop"
		>
			{t.stop}
		</Button>

		<!-- #147: the mixer below - mute toggle, master/crossfade/layer sliders - stays
			native. It is the ambient player's transport, not a form: the range inputs
			carry the browser's own slider track and thumb, which an Input's text-box
			chrome would replace, and the mute glyph is a two-state icon, not a label a
			Button variant expresses. -->
		<div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
			<label
				class="flex min-w-0 flex-1 items-center gap-2 text-meta text-ink-2"
				for="ambient-master-volume"
			>
				{t.master}
				<input
					id="ambient-master-volume"
					class="h-11 min-w-0 flex-1 accent-primary"
					type="range"
					min="0"
					max="1"
					step="0.01"
					value={masterVolume}
					oninput={(e) => setMaster(Number(e.currentTarget.value))}
				/>
			</label>
			<label class="flex items-center gap-1 text-meta text-muted" for="ambient-crossfade-seconds">
				{t.crossfade}
				<input
					id="ambient-crossfade-seconds"
					type="number"
					min="1"
					max="20"
					step="0.5"
					class="h-11 w-16 rounded-md border-[1.5px] border-edge bg-field px-2 text-ink"
					value={crossfadeSeconds}
					oninput={(e) => (crossfadeSeconds = Number(e.currentTarget.value))}
				/>
				s
			</label>
		</div>

		<ul class="mt-3 flex flex-col gap-1.5" aria-label={t.layersAriaLabel}>
			{#each activeLayers as layer, index (layer.id)}
				{@const name = pack?.quiet ? t.layer(index + 1) : layer.prompt}
				{@const layerState = layerVolumes[layer.id] ?? { muted: false, volume: layer.volume }}
				<li class="flex flex-wrap items-center gap-x-2 text-meta">
					<button
						type="button"
						class="grid size-11 flex-none cursor-pointer place-items-center rounded-md text-ink hover:bg-frame"
						aria-pressed={layerState.muted}
						aria-label={layerState.muted ? t.unmuteLayer(name) : t.muteLayer(name)}
						onclick={() => toggleMute(layer.id)}
					>
						{#if layerState.muted}
							<VolumeXIcon aria-hidden="true" class="size-4.5" />
						{:else}
							<Volume2Icon aria-hidden="true" class="size-4.5" />
						{/if}
					</button>
					<span
						class="w-20 flex-none rounded-full bg-panel-2 px-2 py-0.5 text-center text-meta text-ink-2"
					>
						{t.loopType[layer.loopType]}
					</span>
					<span class="min-w-0 flex-1 truncate text-ink-2">{name}</span>
					<input
						class="h-11 w-full accent-primary"
						aria-label={name}
						type="range"
						min="0"
						max="1"
						step="0.01"
						value={layerState.volume}
						oninput={(e) => setLayerVolume(layer.id, Number(e.currentTarget.value))}
					/>
				</li>
			{/each}
		</ul>

		{#if showDiagnostics && diagnostics}
			<pre
				use:keyboardScrollable={t.audioGraphAriaLabel}
				class="relative mt-3 overflow-x-auto rounded-lg bg-panel-2 p-2 text-meta text-ink-2">{JSON.stringify(
					diagnostics,
					null,
					2
				)}</pre>
		{/if}
	{/if}

	{#if pack && offer}
		<div class="mt-3 border-t border-line pt-3">
			<p class="text-meta text-muted">{t.missing(offer.sounds, offer.perSound)}</p>
			{@render createButton(t.createMissing, offer.sounds * offer.perSound)}
		</div>
	{/if}

	{#if error}
		<Notice tone="danger" class="mt-2" role="alert">{error}</Notice>
	{/if}
</div>
