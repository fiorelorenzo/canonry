<script lang="ts">
	/**
	 * LOR-1274, RD14: the session the map is shown at. A slider, so it works with a finger and
	 * with the arrow keys alike, a button that plays the sessions one after another, and how
	 * many links changed, which opens the list of them.
	 */
	import PauseIcon from '@lucide/svelte/icons/pause';
	import PlayIcon from '@lucide/svelte/icons/play';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { MapData } from '#lib/map/types.ts';

	let {
		sessions,
		index,
		locale,
		changes,
		onplay,
		onpick,
		onsettle,
		onchanges
	}: {
		sessions: MapData['sessions'];
		/** The session shown, as a place in `sessions`. */
		index: number;
		locale: Locale;
		/** What changed on the way here; null on the first session. */
		changes: { appeared: number; disappeared: number; label: string } | null;
		/** The next session, as the playing reaches it. */
		onplay: (index: number) => void;
		/** A session the GM chose. */
		onpick: (index: number) => void;
		/** The slider was let go on the session it chose. */
		onsettle: () => void;
		onchanges: () => void;
	} = $props();

	const t = $derived(messages(locale).map);
	const uid = $props.id();
	const now = $derived(sessions[index]!);
	/** How long one session stays before the next. */
	const DWELL = 1700;

	let playing = $state(false);
	function play() {
		playing = !playing;
		// From the last one there is nowhere to go but the start.
		if (playing && index === sessions.length - 1) onplay(0);
	}
	$effect(() => {
		if (!playing) return;
		const next = index + 1;
		const timer = setTimeout(() => {
			if (next < sessions.length) onplay(next);
			else playing = false;
		}, DWELL);
		return () => clearTimeout(timer);
	});
</script>

<div class="flex h-14 items-center gap-2 rounded-2xl bg-panel pr-1.5 pl-1.5">
	{#if sessions.length > 1}
		<button
			type="button"
			class="grid size-11 shrink-0 cursor-pointer place-items-center rounded-xl bg-primary text-primary-foreground transition-transform focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none active:scale-95 [&>svg]:size-5"
			aria-label={playing ? t.pause : t.play}
			onclick={play}
		>
			{#if playing}<PauseIcon aria-hidden="true" />{:else}<PlayIcon aria-hidden="true" />{/if}
		</button>
	{/if}
	<div class="min-w-0 flex-1 px-1">
		<label
			for="{uid}-range"
			title={t.sessionAt(now.ordinal, now.name)}
			class="block truncate font-serif text-body font-semibold text-ink"
		>
			{t.sessionAt(now.ordinal, now.name)}
		</label>
		{#if sessions.length > 1}
			<div
				class="relative h-4 rounded-full has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
			>
				<div class="absolute inset-x-0 top-1/2 flex -translate-y-1/2 gap-0.5" aria-hidden="true">
					{#each sessions as session, i (session.ordinal)}
						<span
							class={[
								'h-1.5 flex-1 rounded-full transition-colors',
								i <= index ? 'bg-ink' : 'bg-line'
							]}
						></span>
					{/each}
				</div>
				<input
					id="{uid}-range"
					type="range"
					class="absolute -inset-y-3 h-10 w-full cursor-pointer opacity-0"
					min="0"
					max={sessions.length - 1}
					step="1"
					value={index}
					aria-valuetext={t.sessionAt(now.ordinal, now.name)}
					oninput={(event) => {
						playing = false;
						onpick(Number(event.currentTarget.value));
					}}
					onchange={onsettle}
				/>
			</div>
		{/if}
	</div>
	{#if changes}
		<button
			type="button"
			class="flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-2.5 text-meta font-semibold text-ink-2 tabular-nums hover:bg-frame focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
			aria-label={changes.label}
			title={changes.label}
			onclick={onchanges}
		>
			<span aria-hidden="true">+{changes.appeared}</span>
			<span aria-hidden="true" class="text-muted">−{changes.disappeared}</span>
		</button>
	{/if}
</div>
