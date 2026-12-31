<script lang="ts">
	/**
	 * The players' wiki as the product fills it: the GM reveals an entry's sentences, and what
	 * is fenced off as secret never gets there.
	 */
	import { APP_SAMPLE_WORLD_URL } from '#lib/app.ts';
	import { CHROME } from '#lib/copy/chrome.ts';
	import { arrive } from '#lib/arrive.ts';
	import { SECONDARY_BUTTON } from '#lib/button.ts';
	import type { HomeCopy } from '#lib/copy/home.ts';
	import type { Locale } from '#lib/i18n.ts';
	import Icon from '../Icon.svelte';
	import InlineLink from '../InlineLink.svelte';
	import ExampleLabel from './ExampleLabel.svelte';
	import KindToken from './KindToken.svelte';

	let { t, example, locale }: { t: HomeCopy['players']; example: string; locale: Locale } =
		$props();

	let revealed = $state([true, false, false]);
</script>

<section class="shell pt-24 lg:pt-40">
	<h2 class="max-w-[17ch] font-display text-chapter text-balance" {@attach arrive}>{t.heading}</h2>
	<ExampleLabel text={example} class="mt-8" />
	<div class="mt-2 grid gap-4 lg:grid-cols-[1.15fr_0.85fr]" {@attach arrive}>
		<div class="rounded-surface bg-panel p-6 sm:p-8">
			<p class="flex items-center gap-3">
				<KindToken kind="place" class="size-12" />
				<b class="font-display text-head">{t.place}</b>
				<span class="ml-auto text-body text-muted">{t.you}</span>
			</p>
			<ul class="mt-4">
				{#each t.sentences as sentence, i (sentence)}
					<li class="flex min-h-16 items-center justify-between gap-3 py-2">
						<span id="sentence-{i}" class="font-serif text-prose">{sentence}</span>
						<!-- One button through both states, so the focus stays on it. -->
						<button
							type="button"
							class="{SECONDARY_BUTTON} needs-script shrink-0 aria-disabled:bg-transparent aria-disabled:text-muted"
							aria-disabled={revealed[i]}
							aria-describedby="sentence-{i}"
							onclick={() => (revealed[i] = true)}
						>
							<Icon name={revealed[i] ? 'eye' : 'eye-off'} size={18} />
							{revealed[i] ? t.revealed : t.reveal}
						</button>
					</li>
				{/each}
				<li class="flex min-h-16 items-center justify-between gap-3 py-2">
					<span class="font-serif text-prose">{t.secret}</span>
					<span class="flex shrink-0 items-center gap-2 px-3.5 text-body font-semibold text-muted">
						<Icon name="lock" size={18} />{t.secretLabel}
					</span>
				</li>
			</ul>
		</div>
		<div class="rounded-surface bg-ink p-6 text-paper sm:p-8">
			<p class="flex items-center gap-3">
				<KindToken kind="place" class="size-12" />
				<b class="font-display text-head">{t.place}</b>
				<span class="ml-auto text-body opacity-75">{t.them}</span>
			</p>
			<div class="mt-4 grid gap-3" aria-live="polite">
				{#each t.sentences as sentence, i (sentence)}
					{#if revealed[i]}
						<p class="pop py-2 font-serif text-prose">{sentence}</p>
					{/if}
				{/each}
			</div>
		</div>
	</div>
	<p class="mt-5 flex flex-wrap gap-x-4 gap-y-2 text-ink-2">
		{t.sample}
		<InlineLink href={APP_SAMPLE_WORLD_URL} rel="external">{CHROME[locale].sample}</InlineLink>
	</p>
</section>
