<script lang="ts">
	import { APP_SAMPLE_WORLD_URL, APP_SIGN_UP_URL } from '#lib/app.ts';
	import { OUTLINE_BUTTON_LARGE, PRIMARY_BUTTON_LARGE, QUIET_BUTTON_LARGE } from '#lib/button.ts';
	import { DEMO } from '#lib/copy/demo.ts';
	import { HOME } from '#lib/copy/home.ts';
	import type { Locale } from '#lib/i18n.ts';
	import { PAGE_PATH } from '#lib/nav.ts';
	import AiSwitch from '../AiSwitch.svelte';
	import Badge from '../Badge.svelte';
	import Icon from '../Icon.svelte';
	import InlineLink from '../InlineLink.svelte';
	import LineSample from '../LineSample.svelte';
	import NewsletterForm from '../NewsletterForm.svelte';
	import PageHead from '../PageHead.svelte';
	import PlayersDemo from '../PlayersDemo.svelte';
	import PropagationDemo from '../PropagationDemo.svelte';
	import SiteHeader from '../SiteHeader.svelte';
	import TableDemo from '../TableDemo.svelte';

	let {
		locale,
		origin,
		form
	}: { locale: Locale; origin: string; form?: { ok?: boolean; error?: string } | null } = $props();

	let t = $derived(HOME[locale]);

	const SECTION = 'mx-auto max-w-[77.5rem] px-4 pt-12 md:px-8 md:pt-18';
</script>

<PageHead {locale} page="home" title={t.title} description={t.description} {origin} />

<!-- The header is rendered here, not by the layout: the first screen's ground runs behind
     it, the headline and the top of the demo, as one piece. -->
<div class="relative isolate">
	<SiteHeader {locale} />

	<main id="main">
		<div class="relative">
			<div class="ground ground-first" aria-hidden="true"><span></span></div>
			<div
				class="mx-auto grid max-w-[77.5rem] gap-3.5 px-4 pt-2 pb-6 md:px-8 md:pt-4 md:pb-9 lg:grid-cols-[1.1fr_1fr] lg:items-end lg:gap-x-14"
			>
				<h1 class="max-w-[13ch] font-display text-hero text-balance">{t.hero.heading}</h1>
				<div class="grid gap-4">
					<p class="max-w-[56ch] text-prose text-ink-2">{t.hero.lead}</p>
					<div class="flex flex-wrap gap-2.5">
						<a href={APP_SIGN_UP_URL} rel="external" class="{PRIMARY_BUTTON_LARGE} max-sm:w-full">
							{t.hero.signUp}
						</a>
						<a
							href={APP_SAMPLE_WORLD_URL}
							rel="external"
							class="{OUTLINE_BUTTON_LARGE} max-sm:w-full"
						>
							{t.hero.sample}
						</a>
					</div>
					<p class="text-meta text-ink-2">{t.hero.note}</p>
				</div>
			</div>
		</div>
		<div class="mx-auto max-w-[77.5rem] px-4 md:px-8">
			<PropagationDemo {locale} />
		</div>
		<p class="mx-auto mt-2.5 max-w-[77.5rem] px-4 text-meta text-muted md:px-8">
			{DEMO[locale].footnote}
		</p>

		<section class="{SECTION} grid items-start gap-10 lg:grid-cols-2 lg:gap-x-16">
			<div>
				<h2 class="mb-2.5 font-display text-head">{t.rules.heading}</h2>
				<p class="max-w-[56ch] text-prose text-ink-2">{t.rules.lead}</p>
				<dl class="mt-5 border-t border-line">
					{#each [['canon', t.rules.solid], ['proposed', t.rules.dashed], ['derived', t.rules.dotted]] as const as [kind, line] (kind)}
						<div
							class="grid items-center gap-x-4 gap-y-1 border-b border-line py-3.5 sm:grid-cols-[11.5rem_1fr]"
						>
							<dt class="flex items-center gap-3 font-bold">
								<LineSample {kind} />{line.name}
							</dt>
							<dd class="text-ink-2">{line.text}</dd>
						</div>
					{/each}
				</dl>
			</div>
			<div class="grid gap-4 rounded-lg border-[1.5px] border-line-2 p-5">
				<h3 class="text-title font-semibold">{t.flag.heading}</h3>
				{#each [[t.flag.first, t.flag.firstFrom], [t.flag.second, t.flag.secondFrom]] as [quote, from] (from)}
					<div class="grid gap-0.5 border-l-[3px] border-selected-strong pl-3">
						<q class="font-serif">{quote}</q>
						<cite class="text-meta text-muted not-italic">{from}</cite>
					</div>
				{/each}
				<p><Badge tone="warn" icon="triangle-alert" label={t.flag.badge} /></p>
				<p class="text-ink-2">{t.flag.text}</p>
			</div>
		</section>

		<section class="mt-12 border-y border-line bg-panel-2 md:mt-18">
			<div class="mx-auto max-w-[77.5rem] px-4 py-12 md:px-8 md:py-18">
				<h2
					class="mx-auto mb-7 max-w-[26ch] font-display text-hero text-balance md:mb-12 md:text-center"
				>
					{t.inout.heading}
				</h2>
				<div class="grid items-start gap-10 lg:grid-cols-[1fr_1.15fr_1fr]">
					<div class="grid gap-3.5">
						<h3 class="text-title font-semibold">{t.inout.haveHeading}</h3>
						<ul class="border-t border-line">
							{#each t.inout.sources as source (source.name)}
								<li class="grid grid-cols-[6rem_1fr] gap-2.5 border-b border-line py-2.5">
									<b>{source.name}</b><span class="text-ink-2">{source.what}</span>
								</li>
							{/each}
						</ul>
					</div>
					<div class="grid gap-3.5">
						<h3 class="text-title font-semibold">{t.inout.previewHeading}</h3>
						<div class="grid gap-4 rounded-lg bg-panel p-5 float-edge">
							<p class="flex items-center gap-2.5 font-bold">
								<Icon name="file-archive" size={22} />{t.inout.file}
							</p>
							<div>
								<p class="font-display text-head">{t.inout.detected}</p>
								<p class="text-ink-2">{t.inout.count}</p>
							</div>
							<ul class="border-t border-line">
								{#each t.inout.shows as shown (shown)}
									<li class="flex items-center gap-2.5 border-b border-line py-2.5">
										<Icon name="check" />{shown}
									</li>
								{/each}
							</ul>
							<p class="text-meta text-muted">{t.inout.start}</p>
						</div>
					</div>
					<div class="grid min-w-0 gap-3.5">
						<h3 class="text-title font-semibold">{t.inout.takeHeading}</h3>
						<pre
							class="overflow-x-auto rounded-lg border border-line bg-panel px-4 py-3.5 text-meta leading-6">valdoria-reach-export.zip
├── aldric-vane.md
├── the-gilded-rat.md
└── README.md</pre>
						<p class="text-ink-2">{t.inout.takeText}</p>
						<p>
							<InlineLink href={PAGE_PATH[locale].export}>{t.inout.takeLink}</InlineLink>
						</p>
					</div>
				</div>
			</div>
		</section>

		<section class={SECTION}>
			<div class="mb-5 grid gap-2">
				<h2 class="font-display text-head">{t.players.heading}</h2>
				<p class="max-w-[56ch] text-prose text-ink-2">{t.players.lead}</p>
			</div>
			<PlayersDemo t={t.players} />
			<p class="mt-4">
				<InlineLink href={APP_SAMPLE_WORLD_URL} rel="external">{t.players.link}</InlineLink>
			</p>
		</section>

		<section class="relative isolate mt-12 pb-12 md:mt-18 md:pb-18">
			<div class="ground ground-night" aria-hidden="true"><span></span></div>
			<div class="{SECTION} grid items-center gap-7 lg:grid-cols-2 lg:gap-x-16">
				<div class="grid gap-3.5">
					<h2 class="font-display text-head">{t.table.heading}</h2>
					<p class="max-w-[56ch] text-prose text-ink-2">{t.table.lead}</p>
					<p class="text-ink-2">{t.table.npcNote}</p>
				</div>
				<TableDemo t={t.table} />
			</div>
		</section>

		<section class={SECTION}>
			<div class="border-t-[1.5px] border-ink">
				<AiSwitch t={t.ai} />
				<div
					class="grid gap-3.5 border-b border-line py-6 lg:grid-cols-[18rem_1fr_20rem] lg:gap-10"
				>
					<h2 class="self-center font-display text-head">{t.language.heading}</h2>
					<p class="self-center">{t.language.text}</p>
					<div class="grid gap-0.5 self-center border-l-[3px] border-selected-strong pl-3">
						<q class="font-serif" lang={t.language.quoteLang}>{t.language.quote}</q>
						<cite class="text-meta text-muted not-italic">{t.language.cite}</cite>
					</div>
				</div>
				<div
					class="grid gap-3.5 border-b border-line py-6 lg:grid-cols-[18rem_1fr_20rem] lg:gap-10"
				>
					<h2 class="self-center font-display text-head">{t.price.heading}</h2>
					<p class="self-center">{t.price.text}</p>
					<div class="grid justify-items-start gap-2 self-center">
						<span class="text-meta text-muted">{t.price.ceilingLabel}</span>
						<Badge tone="warn" icon="clock" label={t.price.notDecided} />
						<InlineLink href={PAGE_PATH[locale].pricing}>{t.price.link}</InlineLink>
					</div>
				</div>
			</div>
		</section>

		<section
			class="mx-auto grid max-w-[45rem] justify-items-center gap-3.5 px-4 pt-12 text-center md:px-8 md:pt-18"
		>
			<h2 class="font-display text-page-title text-balance">{t.closing.heading}</h2>
			<p class="text-prose text-ink-2">{t.closing.lead}</p>
			<div class="flex w-full flex-wrap justify-center gap-2.5">
				<a href={APP_SIGN_UP_URL} rel="external" class="{PRIMARY_BUTTON_LARGE} max-sm:w-full">
					{t.closing.signUp}
				</a>
				<a href={APP_SAMPLE_WORLD_URL} rel="external" class="{QUIET_BUTTON_LARGE} max-sm:w-full">
					{t.closing.sample}
				</a>
			</div>
			<div id="newsletter" class="mt-7 w-full max-w-md border-t border-line pt-6 text-left">
				<NewsletterForm {form} />
			</div>
		</section>
	</main>
</div>

<style>
	/* The warm ground of the first screen and of the table, with the lamp's circle on it. */
	.ground {
		position: absolute;
		inset: 0;
		z-index: -1;
		overflow: hidden;
		background: var(--color-frame);
		pointer-events: none;
	}

	.ground span {
		position: absolute;
		top: -12rem;
		right: -10rem;
		width: 45rem;
		aspect-ratio: 1;
		border-radius: 9999px;
		background: var(--color-frame-2);
	}

	/* Up over the header, and down behind the top of the demo. */
	.ground-first {
		inset: -4.5rem 0 -4.5rem;
	}

	.ground-night span {
		top: -5rem;
		right: -7rem;
	}

	@media (max-width: 45rem) {
		.ground-first {
			inset: -3.75rem 0 -3rem;
		}

		.ground span {
			top: -9rem;
			right: -13rem;
			width: 26rem;
		}
	}
</style>
