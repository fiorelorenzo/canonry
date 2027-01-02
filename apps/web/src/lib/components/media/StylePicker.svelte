<script lang="ts">
	/**
	 * The style of a world's pictures (LOR-2271): the curated styles, each by one large example
	 * and its name, and under them the three examples of the chosen one. A press is the choice:
	 * `onchoose` gets the style's id, `''` for no style, and the radio that was pressed, whose
	 * form the caller may submit. The radios are named `presetId`.
	 */
	import BanIcon from '@lucide/svelte/icons/ban';
	import { AcceptMark } from '#lib/components/ui/accept-mark/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let {
		styles,
		selected,
		previous = false,
		disabled = false,
		narrow = false,
		onchoose,
		locale
	}: {
		styles: readonly { id: string; slug: string; name: string }[];
		/** The chosen style's id, `''` for no style, null while nobody has answered. */
		selected: string | null;
		/** The world still draws in the words it had before the curated styles. */
		previous?: boolean;
		disabled?: boolean;
		/** In a side panel: two to a row, and no further examples. */
		narrow?: boolean;
		onchoose: (id: string, radio: HTMLInputElement) => void;
		locale: Locale;
	} = $props();

	const t = $derived(messages(locale).universe.settings.imageStyle);
	const uid = $props.id();

	/** The three examples every style has, with the size they were made at. */
	const EXAMPLES = [
		{ file: 'woman', width: 480, height: 640 },
		{ file: 'inn', width: 640, height: 366 },
		{ file: 'ledger', width: 480, height: 640 }
	] as const;
	const example = (slug: string, file: string) => `/style-examples/${slug}/${file}.webp`;

	// What was pressed shows at once, before the save answers.
	let pressed = $derived(selected);
	let shown = $derived(styles.find((style) => style.id === pressed));

	const card =
		'flex cursor-pointer flex-col overflow-hidden rounded-lg bg-panel text-left has-checked:bg-selected has-focus-visible:outline-2 has-focus-visible:outline-focus has-checked:forced-colors:outline-2';
</script>

{#snippet radio(id: string)}
	<input
		type="radio"
		name="presetId"
		value={id}
		checked={pressed === id}
		{disabled}
		class="sr-only"
		onchange={(event) => {
			pressed = id;
			onchoose(id, event.currentTarget);
		}}
	/>
{/snippet}

{#snippet name(label: string, checked: boolean)}
	<span class="flex items-center gap-1 px-2 py-2 text-body font-medium text-ink">
		{label}
		{#if checked}
			<AcceptMark class="size-3.5 shrink-0 text-ink" />
			<span class="sr-only">{t.selectedLabel}</span>
		{/if}
	</span>
{/snippet}

<div
	role="radiogroup"
	aria-label={t.heading}
	class={['grid', narrow ? 'grid-cols-4 gap-1.5' : 'grid-cols-2 gap-3 md:grid-cols-4']}
>
	{#each styles as style (style.id)}
		<label class={card}>
			{@render radio(style.id)}
			<img
				src={example(style.slug, 'woman')}
				alt=""
				width="480"
				height="640"
				loading="lazy"
				class="aspect-3/4 w-full object-cover"
			/>
			{@render name(style.name, pressed === style.id)}
		</label>
	{/each}
	<label class={card}>
		{@render radio('')}
		<span class="grid aspect-3/4 w-full place-items-center bg-panel-2">
			<BanIcon class="size-8 text-muted" aria-hidden="true" />
		</span>
		{@render name(t.none, pressed === '')}
		<span class={['px-2 pb-2 text-meta text-ink-2', narrow && 'sr-only']}>{t.noneDescription}</span>
	</label>
</div>

{#if previous && pressed === selected}
	<p class="mt-3 flex items-center gap-1 rounded-lg bg-selected px-3 py-2 text-body text-ink">
		<AcceptMark class="size-3.5 shrink-0" />
		<span><span class="font-medium">{t.previous}.</span> {t.previousDescription}</span>
	</p>
{/if}

{#if shown && !narrow}
	<figure class="mt-4" aria-labelledby={`${uid}-examples`}>
		<figcaption id={`${uid}-examples`} class="text-meta text-ink-2">
			{t.examples(shown.name)}
		</figcaption>
		<!-- The wide one takes two columns, and stands under the others on a phone. -->
		<div class="mt-2 grid grid-cols-2 items-start gap-3 sm:grid-cols-4">
			{#each EXAMPLES as picture (picture.file)}
				<img
					src={example(shown.slug, picture.file)}
					alt=""
					width={picture.width}
					height={picture.height}
					class={[
						'h-auto w-full rounded-lg',
						picture.width > picture.height && 'col-span-2 max-sm:order-last'
					]}
				/>
			{/each}
		</div>
	</figure>
{/if}
