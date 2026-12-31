<script lang="ts">
	/**
	 * Round eleven P6, which reverses O2 (#284) narrowly: an entry with no cover shows a
	 * placeholder, and only to somebody who can write to that world. Round twelve's Q5
	 * (#366) amends P6 a day later: it asks upload or generate where it stands, instead of
	 * pointing at the Images section.
	 *
	 * O2's reason for refusing a placeholder is the reason this file exists as its own
	 * component rather than as an absent branch inside `EntryCover.svelte`. That reason was
	 * a reader being shown an invitation they cannot accept, and it survives untouched: only the
	 * GM's entry page mounts this, and the players' wiki (`/p/<universe>/<slug>`) imports
	 * `EntryCover` alone, so a player is sent no slot, not a slot hidden with CSS.
	 *
	 * It is one row until there is a cover (LV1): an empty slot the size of the picture took a
	 * third of the page to say three words.
	 *
	 * **It is an affordance, not a signpost.** Issue #385 (decision R10) retires the
	 * cover-only `EntryCoverDialog`: pressing this now opens the same `MediaGallery` the
	 * rail and the editor open, in full mode. "Use as cover" is still the accept and still
	 * lands on `media/cover`, which is where O2 put it - it is simply one action among the
	 * gallery's five now, upload and generate are its own ways in at the top, and there is
	 * no second, narrower surface duplicating any of that.
	 *
	 * Colours are the theme's own furniture tokens. Not the copilot's family: round eleven
	 * P2 is explicit that a hue marking chrome marks nothing, and an empty cover slot is
	 * furniture, with no word a model wrote anywhere near it.
	 */
	import type { ShippedEntityKind } from '@canonry/db/schema';
	import { resolve } from '$app/paths';
	import ImagePlusIcon from '@lucide/svelte/icons/image-plus';
	import MediaGallery, { type MediaGalleryData } from './MediaGallery.svelte';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let {
		universeSlug,
		entitySlug,
		entityName,
		entityType,
		aiEnabled,
		hasImageStyle,
		assets,
		coverAssetId,
		styleModifier,
		entityImagePromptModifier,
		portraitPrice,
		variantsPrice,
		portraitModel,
		variantsModel,
		locale

		/** Issue #408, decision S3: threaded straight through into `galleryData` below -
		 * the actual generate-control gating lives in `MediaGallery.svelte` itself, since
		 * this placeholder only ever opens that same dialog. */
	}: {
		universeSlug: string;
		entitySlug: string;
		entityName: string;
		entityType: ShippedEntityKind;
		aiEnabled: boolean;
		hasImageStyle: boolean;
		assets: MediaGalleryData['assets'];
		coverAssetId: string | null;
		styleModifier: string | null;
		entityImagePromptModifier: string | null;
		portraitPrice: number;
		variantsPrice: number;
		portraitModel: MediaGalleryData['portraitModel'];
		variantsModel: MediaGalleryData['variantsModel'];
		locale: Locale;
	} = $props();

	let t = $derived(messages(locale).entry.cover);
	let galleryOpen = $state(false);

	let galleryData = $derived<MediaGalleryData>({
		universeSlug,
		entitySlug,
		entityName,
		entityType,
		aiEnabled,
		hasImageStyle,
		assets,
		coverAssetId,
		styleModifier,
		entityImagePromptModifier,
		portraitPrice,
		variantsPrice,
		portraitModel,
		variantsModel
	});
</script>

<button
	type="button"
	onclick={() => (galleryOpen = true)}
	class="flex min-h-12 w-full items-center gap-3 rounded-lg bg-panel-2 px-4 text-left font-semibold text-ink transition-all hover:bg-frame-2 active:scale-[0.98]"
>
	<ImagePlusIcon class="size-5 shrink-0 text-muted" aria-hidden="true" />
	{t.placeholderAction}
</button>
{#if !hasImageStyle}
	<!-- Issue #473: this world has no image style, so every generate control in the
	     dialog this opens (`MediaGallery`, decisions S3/T3) refuses. This is a real,
	     separate link to the fix - it cannot nest inside the row's own `<button>` - the
	     same settings anchor `media.noStyle.link` already uses once the dialog is open. -->
	<!-- eslint-disable svelte/no-navigation-without-resolve -- settings anchor:
	     resolve() plus a same-page fragment the rule cannot see through. -->
	<InlineLink
		href={`${resolve(`w/${universeSlug}/settings/media`)}#setup-image-style`}
		class="mt-1 block text-meta font-medium"
	>
		{t.placeholderNoStyleLink}
	</InlineLink>
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
{/if}

<MediaGallery bind:open={galleryOpen} data={galleryData} {locale} />
