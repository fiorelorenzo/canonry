<script lang="ts">
	/**
	 * The players' wiki as the product fills it: the GM reveals an entry, whole, and the
	 * blocks fenced off as secret stay hidden even then.
	 */
	import { tick } from 'svelte';
	import { OUTLINE_BUTTON_SMALL } from '#lib/button.ts';
	import type { HomeCopy } from '#lib/copy/home.ts';
	import Badge from './Badge.svelte';
	import Icon from './Icon.svelte';

	let { t }: { t: HomeCopy['players'] } = $props();

	let revealed = $state(false);
	let seen = $state<HTMLElement>();
	// The button goes with the click: focus moves to what the players now read.
	async function reveal() {
		revealed = true;
		await tick();
		seen?.focus();
	}
</script>

<div class="grid items-stretch gap-5 md:grid-cols-2">
	{#each [false, true] as theirs (theirs)}
		<section class="rounded-lg border border-line bg-panel">
			<header class="flex flex-wrap items-center gap-2.5 border-b border-line px-4 py-3">
				<span class="grid size-6 place-items-center rounded-full border-[1.5px] border-ink">
					<Icon name="map-pin" size={13} />
				</span>
				<h3 class="grow font-semibold">The Gilded Rat</h3>
				<span class="text-meta text-muted">{theirs ? t.theirs : t.yours}</span>
			</header>
			{#if !theirs}
				<div class="grid gap-3 px-4 py-3">
					<div class="flex min-h-8 flex-wrap items-center gap-3">
						<Badge
							tone={revealed ? 'ok' : 'plain'}
							icon={revealed ? 'eye' : 'eye-off'}
							label={revealed ? t.revealed : t.notRevealed}
						/>
						{#if !revealed}
							<button type="button" class={OUTLINE_BUTTON_SMALL} onclick={reveal}>
								<Icon name="eye" />{t.reveal}
							</button>
						{/if}
					</div>
					{#each t.sentences as sentence (sentence)}
						<p>{sentence}</p>
					{/each}
					<div class="grid gap-1 rounded-md border border-line bg-panel-2 px-3 py-2">
						<Badge icon="eye-off" label={t.secretLabel} />
						<p>{t.secret}</p>
					</div>
				</div>
			{:else}
				<div
					class="grid content-start gap-3 px-4 py-3 outline-offset-[-2px]"
					bind:this={seen}
					tabindex="-1"
					aria-live="polite"
					data-players-view
				>
					{#if revealed}
						{#each t.sentences as sentence (sentence)}
							<p>{sentence}</p>
						{/each}
					{:else}
						<p class="text-muted">{t.undiscovered}</p>
					{/if}
				</div>
			{/if}
		</section>
	{/each}
</div>
