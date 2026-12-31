<script lang="ts">
	/** The style a new image of the world starts from (#407, S2). */
	import { MAX_INSTRUCTION_CHARS } from '#lib/bounds.ts';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { AcceptMark } from '#lib/components/ui/accept-mark/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const t = $derived(messages(data.locale).universe.settings);
	const tControls = $derived(messages(data.locale).controls);

	let applyingImageStylePreset = $state(false);
	let savingImageStyle = $state(false);

	// Issue #378, decision R3: same "read the last submission, fall back to the loaded
	// row" shape as `aiEnabled`/`propagationCap` above - a successful save shows what was
	// just written without a full reload, a failed one leaves whatever the GM typed
	// alone (the action never returns these keys on failure, so the `in`/`undefined`
	// checks fall through to `data` exactly as they do for the two older fields).
	let imageStyleName = $derived(
		form && 'imageStyleName' in form && form.imageStyleName !== undefined
			? form.imageStyleName
			: data.imageStyleName
	);
	let imageStyleModifier = $derived(
		form && 'imageStyleModifier' in form && form.imageStyleModifier !== undefined
			? form.imageStyleModifier
			: data.imageStyleModifier
	);
	let imageStyleError = $derived(
		form && 'imageStyleError' in form ? form.imageStyleError : undefined
	);
	// Issue #407, decision S2: a preset pick from `?/selectImageStylePreset` returns
	// `selectedPresetId` on success - read here so the grid updates the instant the
	// no-JS full-page reload lands, exactly the "read the last submission, fall back to
	// the loaded row" shape the fields above already use. `?/setImageStyle`'s own
	// success shape carries no such key, so a custom-style save always falls through to
	// `data.currentImageStyleId`, which a full reload has already made fresh.
	let currentImageStyleId = $derived(
		form && 'selectedPresetId' in form && form.selectedPresetId !== undefined
			? form.selectedPresetId
			: data.currentImageStyleId
	);
	// A universe's own custom row is "whatever image_style_id points at that is not one
	// of the six presets" - null (nothing chosen yet) reads as false here on purpose, so
	// a brand new universe opens with no card selected and the custom disclosure closed.
	let isCustomActive = $derived(
		currentImageStyleId !== null &&
			!data.imageStylePresets.some((preset) => preset.id === currentImageStyleId)
	);
	// svelte-ignore state_referenced_locally
	let customOpen = $state(isCustomActive);
	$effect(() => {
		if (isCustomActive) customOpen = true;
	});
</script>

<section id="setup-image-style">
	<h3 class="text-body font-semibold text-ink">{t.imageStyle.heading}</h3>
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
     its six card labels lay out as direct children of the grid below, sibling to
     the "Custom style" disclosure rather than nesting one form inside another
     (invalid HTML) - the form itself still submits normally either way. -->
	<div class="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
		<form
			method="POST"
			action="?/selectImageStylePreset"
			class="contents"
			use:enhance={() => {
				applyingImageStylePreset = true;
				return async ({ update }) => {
					await update();
					applyingImageStylePreset = false;
				};
			}}
		>
			{#each data.imageStylePresets as preset (preset.id)}
				<!-- V9 (round seventeen, #501): a radio card is a control, so it earns the
				 micro-interaction group's "card that lifts under the pointer". `transition-all`
				 rather than a narrower `transition-transform`, the same shape `Button.svelte`'s
				 own press nudge already uses (#147): the border-colour swap on selection and the
				 lift both need to run, and only an unconditional transition class animates the
				 lift back out on pointer-leave too. Transform only, never a shadow - nothing in this app
				 casts one, and a settings
				 card on hover is not that. -->
				<label
					class="flex cursor-pointer flex-col overflow-hidden rounded-lg bg-panel text-left transition-all hover:-translate-y-0.5 has-checked:bg-selected has-focus-visible:ring-3 has-focus-visible:ring-ring/50 has-checked:forced-colors:outline-2"
				>
					<input
						type="radio"
						name="presetId"
						value={preset.id}
						checked={currentImageStyleId === preset.id}
						disabled={applyingImageStylePreset}
						class="sr-only"
						onchange={(event) => {
							event.currentTarget.form?.requestSubmit();
						}}
					/>
					<img
						src={preset.examplePath}
						alt=""
						loading="lazy"
						class="aspect-square w-full object-cover"
					/>
					<span class="flex flex-1 flex-col gap-0.5 px-2 py-2">
						<span class="flex items-center gap-1 text-body font-medium text-ink">
							{preset.name}
							{#if currentImageStyleId === preset.id}
								<AcceptMark class="size-3.5 shrink-0 text-ink" />
								<span class="sr-only">{t.imageStyle.selectedLabel}</span>
							{/if}
						</span>
						<span class="text-meta text-ink-2">{preset.description}</span>
					</span>
				</label>
			{/each}
			<noscript>
				<Button type="submit" variant="secondary" size="sm" class="col-span-full w-fit">
					{tControls.apply}
				</Button>
			</noscript>
		</form>

		<details
			class={[
				'flex flex-col overflow-hidden rounded-lg text-left',
				isCustomActive ? 'bg-selected forced-colors:outline-2' : 'bg-panel'
			]}
			bind:open={customOpen}
		>
			<summary
				class="flex cursor-pointer list-none items-center gap-1.5 px-3 py-2.5 text-body font-medium text-ink [&::-webkit-details-marker]:hidden"
			>
				<span
					class="text-meta text-ink-2 transition-transform"
					class:rotate-90={customOpen}
					aria-hidden="true"
				>
					&#9656;
				</span>
				{t.imageStyle.customCard.label}
				{#if isCustomActive}
					<AcceptMark class="size-3.5 shrink-0 text-ink" />
					<span class="sr-only">{t.imageStyle.selectedLabel}</span>
				{/if}
			</summary>
			<div class="border-t border-line px-3 py-3">
				<p class="text-meta text-ink-2">{t.imageStyle.customCard.hint}</p>
				<form
					method="POST"
					action="?/setImageStyle"
					class="mt-3 flex flex-col gap-3"
					use:enhance={() => {
						savingImageStyle = true;
						return async ({ update }) => {
							await update();
							savingImageStyle = false;
						};
					}}
				>
					<label class="flex flex-col gap-1 text-body text-ink-2">
						{t.imageStyle.nameLabel}
						<Input name="name" value={imageStyleName} required />
					</label>
					<label class="flex flex-col gap-1 text-body text-ink-2">
						{t.imageStyle.promptModifierLabel}
						<Textarea
							name="promptModifier"
							rows={2}
							value={imageStyleModifier}
							maxlength={MAX_INSTRUCTION_CHARS}
							required
						/>
					</label>
					<Button
						type="submit"
						variant="secondary"
						class="w-fit"
						busy={savingImageStyle}
						busyLabel={t.imageStyle.saving}
					>
						{t.imageStyle.save}
					</Button>
				</form>
			</div>
		</details>
	</div>
	{#if imageStyleError}
		<p class="mt-2 text-body text-danger">{imageStyleError}</p>
	{/if}
</section>

<section class="mt-8 border-t border-line pt-4">
	<h3 class="text-body font-semibold text-ink">{t.sounds.heading}</h3>
	<p class="mt-1 max-w-measure text-body text-ink-2">{t.sounds.text}</p>
	<InlineLink href={resolve(`w/${data.current.slug}/table`)} class="mt-2 inline-block text-body">
		{t.sounds.openTable}
	</InlineLink>
</section>
