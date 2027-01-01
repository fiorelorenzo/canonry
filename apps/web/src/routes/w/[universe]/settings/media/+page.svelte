<script lang="ts">
	/** The style a new image of the world starts from (#407, S2). */
	import BanIcon from '@lucide/svelte/icons/ban';
	import PaletteIcon from '@lucide/svelte/icons/palette';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { AcceptMark } from '#lib/components/ui/accept-mark/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { Save, SaveState } from '#lib/components/ui/save-state/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const t = $derived(messages(data.locale).universe.settings);
	const tControls = $derived(messages(data.locale).controls);

	const preset = new Save((data) => data?.imageStyleError);

	// Issue #407, decision S2: a preset pick from `?/selectImageStylePreset` returns
	// `selectedPresetId` on success - read here so the grid updates the instant the
	// no-JS full-page reload lands, exactly the "read the last submission, fall back to
	// the loaded row".
	let currentImageStyleId = $derived(
		form && 'selectedPresetId' in form && form.selectedPresetId !== undefined
			? form.selectedPresetId
			: data.currentImageStyleId
	);
	// The world's own style, while it is still the one in use.
	let previousStyle = $derived(
		data.imageStylePresets.some((style) => style.id === currentImageStyleId) ||
			currentImageStyleId === null
			? null
			: data.previousStyleName
	);
	// "No style" is picked only once somebody picked it, not on a world nobody has answered.
	let noStyle = $derived(
		currentImageStyleId === null &&
			(data.imageStyleDeclined || (form !== null && 'selectedPresetId' in form))
	);
</script>

<section id="setup-image-style">
	<h3 class="font-display text-title text-ink">{t.imageStyle.heading}</h3>
	<p class="mt-1 max-w-measure text-body text-ink-2">
		{t.imageStyle.description(data.current.name)}
	</p>

	<!-- Issue #407, decision S2: a grid of cards - example, name, description,
     selected state - replacing the name-plus-prompt form that asked a GM to
     imagine what a sentence of prompt would do to an image. Picking a preset
     posts `?/selectImageStylePreset`, which only ever points universe.image_style_id
     at the shipped row (queries/media.ts's selectUniverseImageStylePreset) - it
     never copies the preset's prompt modifier anywhere, so an improved preset
     improves every world that chose it. The picker form is `class="contents"` so
     its six card labels lay out as direct children of the grid below, and the form
     still submits normally. -->
	<div class="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
		<form
			method="POST"
			action="?/selectImageStylePreset"
			class="contents"
			use:enhance={preset.submit}
		>
			<label
				class="flex cursor-pointer flex-col overflow-hidden rounded-lg bg-panel text-left has-checked:bg-selected has-focus-visible:outline-2 has-focus-visible:outline-focus has-checked:forced-colors:outline-2"
			>
				<input
					type="radio"
					name="presetId"
					value=""
					checked={noStyle}
					disabled={preset.busy}
					class="sr-only"
					onchange={(event) => {
						event.currentTarget.form?.requestSubmit();
					}}
				/>
				<span class="grid aspect-square w-full place-items-center bg-panel-2">
					<BanIcon class="size-8 text-muted" aria-hidden="true" />
				</span>
				<span class="flex items-center gap-1 px-2 pt-2 text-body font-medium text-ink">
					{t.imageStyle.none}
					{#if noStyle}
						<AcceptMark class="size-3.5 shrink-0 text-ink" />
						<span class="sr-only">{t.imageStyle.selectedLabel}</span>
					{/if}
				</span>
				<span class="px-2 pb-2 text-meta text-ink-2">{t.imageStyle.noneDescription}</span>
			</label>
			{#each data.imageStylePresets as style (style.id)}
				<!-- V9 (round seventeen, #501): a radio card is a control, so it earns the
				 micro-interaction group's "card that lifts under the pointer". `transition-all`
				 rather than a narrower `transition-transform`, the same shape `Button.svelte`'s
				 own press nudge already uses (#147): the border-colour swap on selection and the
				 lift both need to run, and only an unconditional transition class animates the
				 lift back out on pointer-leave too. Transform only, never a shadow - nothing in this app
				 casts one, and a settings
				 card on hover is not that. -->
				<label
					class="flex cursor-pointer flex-col overflow-hidden rounded-lg bg-panel text-left transition-all hover:-translate-y-0.5 has-checked:bg-selected has-focus-visible:outline-2 has-focus-visible:outline-focus has-checked:forced-colors:outline-2"
				>
					<input
						type="radio"
						name="presetId"
						value={style.id}
						checked={currentImageStyleId === style.id}
						disabled={preset.busy}
						class="sr-only"
						onchange={(event) => {
							event.currentTarget.form?.requestSubmit();
						}}
					/>
					<img
						src={style.examplePath}
						alt=""
						loading="lazy"
						class="aspect-square w-full object-cover"
					/>
					<span class="flex flex-1 flex-col gap-0.5 px-2 py-2">
						<span class="flex items-center gap-1 text-body font-medium text-ink">
							{style.name}
							{#if currentImageStyleId === style.id}
								<AcceptMark class="size-3.5 shrink-0 text-ink" />
								<span class="sr-only">{t.imageStyle.selectedLabel}</span>
							{/if}
						</span>
						<span class="text-meta text-ink-2">{style.description}</span>
					</span>
				</label>
			{/each}
			<noscript>
				<Button type="submit" variant="secondary" size="sm" class="col-span-full w-fit">
					{tControls.apply}
				</Button>
			</noscript>
		</form>

		{#if previousStyle !== null}
			<!-- Nothing to press: it is what the world has until another card is picked. -->
			<div
				class="flex flex-col overflow-hidden rounded-lg bg-selected forced-colors:outline-2"
				data-previous-style
			>
				<span class="grid aspect-square w-full place-items-center bg-panel-2">
					<PaletteIcon class="size-8 text-muted" aria-hidden="true" />
				</span>
				<span class="flex items-center gap-1 px-2 pt-2 text-body font-medium text-ink">
					{t.imageStyle.previous}
					<AcceptMark class="size-3.5 shrink-0 text-ink" />
					<span class="sr-only">{t.imageStyle.selectedLabel}</span>
				</span>
				<span class="px-2 pb-2 text-meta break-words text-ink-2">{previousStyle}</span>
			</div>
		{/if}
	</div>
	<SaveState save={preset} class="mt-2" />
</section>

<section class="mt-4 rounded-surface bg-panel p-5 md:p-6">
	<h3 class="font-display text-title text-ink">{t.sounds.heading}</h3>
	<p class="mt-1 max-w-measure text-body text-ink-2">{t.sounds.text}</p>
	<InlineLink href={resolve(`w/${data.current.slug}/table`)} class="mt-2 inline-block text-body">
		{t.sounds.openTable}
	</InlineLink>
</section>
