<script lang="ts">
	/**
	 * Issue #129: `/` is the English original and `/it` its Italian counterpart, each indexed
	 * in its own language. Both directions are declared, and `x-default` is English.
	 */
	import { OG_LOCALE, type Locale } from '#lib/i18n.ts';
	import { PAGE_PATH, type PageKey } from '#lib/nav.ts';

	let {
		locale,
		page: key,
		title,
		description,
		origin
	}: {
		locale: Locale;
		page: PageKey;
		title: string;
		description: string;
		origin: string;
	} = $props();

	// The home path is `/`, which the canonical URL of the site leaves off.
	const url = (language: Locale) => origin + PAGE_PATH[language][key].replace(/^\/$/, '');
	let image = $derived(`${origin}/${locale === 'it' ? 'og-it.png' : 'og.png'}`);
</script>

<svelte:head>
	<title>{title}</title>
	<meta name="description" content={description} />
	<link rel="canonical" href={url(locale)} />

	<link rel="alternate" hreflang="en" href={url('en')} />
	<link rel="alternate" hreflang="it" href={url('it')} />
	<link rel="alternate" hreflang="x-default" href={url('en')} />

	<meta property="og:type" content="website" />
	<meta property="og:site_name" content="Canonry" />
	<meta property="og:title" content={title} />
	<meta property="og:description" content={description} />
	<meta property="og:url" content={url(locale)} />
	<meta property="og:image" content={image} />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta property="og:locale" content={OG_LOCALE[locale]} />
	<meta property="og:locale:alternate" content={OG_LOCALE[locale === 'en' ? 'it' : 'en']} />

	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content={title} />
	<meta name="twitter:description" content={description} />
	<meta name="twitter:image" content={image} />
</svelte:head>
