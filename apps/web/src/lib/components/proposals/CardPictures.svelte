<script lang="ts">
	/**
	 * LOR-2259: the pictures a card's accept would attach, each shown and on until the GM takes
	 * its tick off, with the one that becomes the entry's cover said.
	 */
	import { resolve } from '$app/paths';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { CardPictures } from '#lib/server/decision-card.ts';

	let {
		pictures,
		isOn,
		onToggle,
		proposalId,
		universeSlug,
		locale,
		headingLevel,
		compact = false
	}: {
		pictures: CardPictures;
		isOn: (id: string) => boolean;
		/** Absent where nothing is decided any more. */
		onToggle?: (id: string, on: boolean) => void;
		proposalId: string;
		universeSlug: string;
		locale: Locale;
		headingLevel: 2 | 3;
		/** Inside one change of an entry's card: the rows alone, small. */
		compact?: boolean;
	} = $props();

	/** The characters of a file's name that are never cut: its extension and a little before. */
	const NAME_END = 9;

	let t = $derived(messages(locale).proposals.queue);
	// As the accept chooses it: the first it attaches that players may see.
	const cover = $derived(
		pictures.hasCover
			? undefined
			: pictures.items.find((picture) => !picture.gmOnly && isOn(picture.id))?.id
	);
</script>

<section class={compact ? '' : 'border-t border-line px-5 py-4 md:px-9'} data-pictures>
	{#if !compact}
		<svelte:element this={`h${headingLevel}`} class="text-body font-semibold text-ink">
			{t.pictures(pictures.items.length)}
		</svelte:element>
		{#if onToggle}
			<p class="text-meta text-ink-2">{t.picturesHint}</p>
		{/if}
	{/if}
	<!-- One row each, as the links are: the tick, the picture and its name, all in sight. -->
	<ul class="mt-2 space-y-2">
		{#each pictures.items as picture (picture.id)}
			<li class="rounded-md bg-panel-2 px-3 py-2" data-picture={picture.id}>
				<label class="flex min-h-11 items-center gap-3">
					<input
						type="checkbox"
						class="size-5 flex-none accent-primary"
						checked={isOn(picture.id)}
						disabled={!onToggle}
						onchange={(event) => onToggle?.(picture.id, event.currentTarget.checked)}
					/>
					<img
						src={resolve(`w/${universeSlug}/review/${proposalId}/pictures/${picture.id}`)}
						alt=""
						class={[
							'flex-none rounded-md object-cover',
							compact ? 'size-12' : 'size-20',
							!isOn(picture.id) && 'opacity-40'
						]}
					/>
					<span class="min-w-0 flex-1">
						<!-- A name too long for its row loses its middle: its end says what file it is. -->
						<span class="flex text-body text-ink" title={picture.name} aria-hidden="true">
							<span class="truncate">{picture.name.slice(0, -NAME_END)}</span>
							<span class="flex-none whitespace-pre">{picture.name.slice(-NAME_END)}</span>
						</span>
						<span class="sr-only">{picture.name}</span>
						{#if cover === picture.id}
							<span class="block text-meta font-semibold text-ink" data-cover>
								{t.pictureCover}
							</span>
						{/if}
						{#if picture.gmOnly}
							<span class="block text-meta text-ink-2">{t.pictureHidden}</span>
						{/if}
					</span>
				</label>
			</li>
		{/each}
	</ul>
</section>
