<script lang="ts">
	import { APP_SIGN_UP_URL } from '#lib/app.ts';
	import { arrive } from '#lib/arrive.ts';
	import { PRIMARY_BUTTON_LARGE } from '#lib/button.ts';
	import { HOME } from '#lib/copy/home.ts';
	import type { Locale } from '#lib/i18n.ts';
	import type { MapPictureData } from '#lib/server/map-picture.ts';
	import AiSection from '../home/AiSection.svelte';
	import ImportSection from '../home/ImportSection.svelte';
	import Opening from '../home/Opening.svelte';
	import PlayersSection from '../home/PlayersSection.svelte';
	import PriceSection from '../home/PriceSection.svelte';
	import Sage from '../home/Sage.svelte';
	import TableSection from '../home/TableSection.svelte';
	import NewsletterForm from '../NewsletterForm.svelte';
	import PageHead from '../PageHead.svelte';

	let {
		locale,
		origin,
		picture,
		form
	}: {
		locale: Locale;
		origin: string;
		picture: { wide: MapPictureData; narrow: MapPictureData };
		form?: { ok?: boolean; error?: string } | null;
	} = $props();

	let t = $derived(HOME[locale]);
</script>

<PageHead {locale} page="home" title={t.title} description={t.description} {origin} />

<main id="main" class="overflow-x-clip">
	<Opening {locale} {picture} />
	<ImportSection t={t.import} example={t.example} {locale} picture={picture.wide} />
	<PlayersSection t={t.players} example={t.example} {locale} />
	<TableSection t={t.table} example={t.example} {locale} />
	<AiSection t={t.ai} />
	<PriceSection t={t.price} {locale} />

	<section class="shell pt-24 text-center lg:pt-40">
		<div {@attach arrive}>
			<h2 class="mx-auto max-w-[16ch] font-display text-chapter text-balance">
				{t.closing.heading}
			</h2>
			<p class="mt-8">
				<a href={APP_SIGN_UP_URL} rel="external" class={PRIMARY_BUTTON_LARGE}>{t.signUp}</a>
			</p>
			<Sage state="greeting" class="mx-auto mt-8 w-[min(16rem,100%-3.75rem)] sm:w-96" />
		</div>
		<div id="newsletter" class="mx-auto max-w-lg rounded-surface bg-panel p-6 text-left sm:p-8">
			<NewsletterForm {form} />
		</div>
	</section>
</main>
