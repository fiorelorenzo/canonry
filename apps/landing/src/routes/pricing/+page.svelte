<script lang="ts">
	import { OG_LOCALE } from '#lib/i18n.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const title = 'Pricing: Canonry';
	const description = 'What costs credits, what does not, and why there is no number here yet.';
</script>

<svelte:head>
	<title>{title}</title>
	<meta name="description" content={description} />

	<!-- Issue #129: `/pricing` is this page's English path, `/it/pricing` its Italian
	     counterpart on the same page - not the home page, see +layout.svelte's own doc
	     comment on why the language switch has to preserve the page it is on.
	     `x-default` matches the home page's own choice of English. -->
	<link rel="alternate" hreflang="en" href={`${data.origin}/pricing`} />
	<link rel="alternate" hreflang="it" href={`${data.origin}/it/pricing`} />
	<link rel="alternate" hreflang="x-default" href={`${data.origin}/pricing`} />

	<meta property="og:type" content="website" />
	<meta property="og:site_name" content="Canonry" />
	<meta property="og:title" content={title} />
	<meta property="og:description" content={description} />
	<meta property="og:url" content={`${data.origin}/pricing`} />
	<meta property="og:image" content={`${data.origin}/og.png`} />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta property="og:locale" content={OG_LOCALE.en} />
	<meta property="og:locale:alternate" content={OG_LOCALE.it} />

	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content={title} />
	<meta name="twitter:description" content={description} />
	<meta name="twitter:image" content={`${data.origin}/og.png`} />
</svelte:head>

<main id="main" class="mx-auto max-w-2xl px-6 pt-6 pb-16">
	<h1 class="font-display text-page-title text-ink">Pricing</h1>
	<p class="mt-2 max-w-measure text-body text-ink-2">
		The shape of it is decided (SPEC.md &sect;15). The actual number is not, so it is not printed
		below as a placeholder.
	</p>

	<div class="mt-8 flex flex-col gap-6">
		<section class="rounded-lg border border-line bg-panel p-4">
			<h2 class="font-display text-head text-ink">Reading is free</h2>
			<p class="mt-1.5 max-w-measure text-body text-ink-2">
				Embeddings, semantic search, mention suggestions and the retrieval behind an Ask never draw
				on your quota. That holds even with generation switched off: searching your own canon should
				never feel expensive, because that is most of what makes this a wiki rather than a folder.
			</p>
		</section>

		<section class="rounded-lg border border-line bg-panel p-4">
			<h2 class="font-display text-head text-ink">Generation is charged</h2>
			<p class="mt-1.5 max-w-measure text-body text-ink-2">
				A drafted entry, a propagation diff, an Ask answer, an image, an ambient layer and an
				import's extraction each cost credits. A zero-credit call is still recorded in full with its
				tokens and its cost to us; free to you is not free to run.
			</p>
		</section>

		<section class="rounded-lg border border-line bg-panel p-4">
			<h2 class="font-display text-head text-ink">
				A fixed ceiling, never &ldquo;unlimited&rdquo;
			</h2>
			<p class="mt-1.5 max-w-measure text-body text-ink-2">
				Generation is charged, reading is free, and the included plan has a fixed monthly credit
				ceiling - a real, published number, not a soft limit that quietly throttles you. That number
				is not decided yet, so it is not guessed at here: we will publish it before we ask you to
				pay, in plain digits, not behind &ldquo;contact us&rdquo;.
			</p>
		</section>

		<section class="rounded-lg border border-line bg-panel p-4">
			<h2 class="font-display text-head text-ink">Warming has its own budget</h2>
			<p class="mt-1.5 max-w-measure text-body text-ink-2">
				Pre-computed material for table mode - briefs, drafts, portraits warmed ahead of a session -
				spends credits while nobody is watching, so it draws from a separate, visible line rather
				than hiding inside the main quota.
			</p>
		</section>

		<section class="rounded-lg border border-line bg-panel p-4">
			<h2 class="font-display text-head text-ink">Bring your own key</h2>
			<p class="mt-1.5 max-w-measure text-body text-ink-2">
				Use your own model provider key instead of the included quota. Available for anyone who
				wants it, never the default.
			</p>
		</section>

		<section class="rounded-lg border border-line bg-panel p-4">
			<h2 class="font-display text-head text-ink">No opaque credits</h2>
			<p class="mt-1.5 max-w-measure text-body text-ink-2">
				Every chargeable operation's price lives in one table, editable by an admin, in effect
				without a deploy. A price of zero is a legitimate way for an operation to be free; an
				operation nobody has priced fails loudly instead of silently charging nothing.
			</p>
		</section>
	</div>
</main>
