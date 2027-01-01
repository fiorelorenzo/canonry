<script lang="ts">
	import type { PublicImageRow } from '@canonry/db';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let {
		images,
		mediaUrl,
		entityName,
		locale,
		onopen
	}: {
		images: PublicImageRow[];
		mediaUrl: (id: string) => string;
		entityName: string;
		locale: Locale;
		/** Open one on the whole screen. */
		onopen: (src: string) => void;
	} = $props();

	let t = $derived(messages(locale));
	let photos = $derived(images.filter((image) => image.kind === 'image'));
</script>

<!--
	#254: the published-image gallery on a revealed entity's page. Only ever fed
	`PublicImageRow[]` from `publicEntityBySlug`'s own `images` field - already filtered
	to published, gm_only-excluded, revelation-confirmed images, so this component carries
	no visibility logic of its own and cannot second-guess it. `kind === 'image'` is the
	only local filter: an audio media asset (media_kind's other value) has no business
	inside an `<img>` tag, and nothing publishes ambient layers to players yet.

	Bytes come from `/p/[universe]/media/[id]`, the public sibling of the GM's own
	`/w/[universe]/e/[slug]/media/[id]` route, gated by `publicMediaAssetById`'s double
	check rather than anything this component decides.
-->

{#if photos.length > 0}
	<section class="mt-10">
		<h2 class="mb-3 font-display text-head text-ink">{t.players.media.heading}</h2>
		<div class="mt-2 grid grid-cols-2 gap-2">
			{#each photos as image (image.id)}
				<button
					type="button"
					class="cursor-zoom-in overflow-hidden rounded-lg"
					aria-label={t.players.picture.open(entityName)}
					onclick={() => onopen(mediaUrl(image.id))}
				>
					<img src={mediaUrl(image.id)} alt={entityName} class="block h-auto w-full" />
				</button>
			{/each}
		</div>
	</section>
{/if}
