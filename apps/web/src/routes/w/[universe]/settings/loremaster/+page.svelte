<script lang="ts">
	/**
	 * What the Loremaster may do in this world: its voice (#451 U2), whether it writes (C10, the
	 * switch named for what it stops) and how much a save may propose (C3, U3).
	 */
	import { MAX_INSTRUCTION_CHARS } from '#lib/bounds.ts';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import LoremasterFace from '#lib/components/loremaster/LoremasterFace.svelte';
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

	let applyingNarrationStylePreset = $state(false);
	let savingNarrationStyle = $state(false);
	let settingAiEnabled = $state(false);
	let savingPropagationCap = $state(false);

	let aiEnabled = $derived(form?.aiEnabled ?? data.aiEnabled);

	// Annotated, and `undefined` explicitly excluded, because `ActionData` is a union over
	// every action on this page: `'propagationCap' in form` narrows to the member that has
	// the key but still admits `undefined` for it, which then leaks into `capInput` and the
	// number input's own `number` prop.
	let propagationCap = $derived<number | null>(
		form && 'propagationCap' in form && form.propagationCap !== undefined
			? form.propagationCap
			: data.propagationCap
	);
	let noLimit = $state(propagationCap === null);
	// 25 as a starting point mirrors packages/db/src/schema/universe.ts's own column
	// default - not authoritative here, it is only what the number field shows if a GM
	// switches off "no limit" without ever having typed a number of their own.
	let capInput = $state(propagationCap ?? 25);
	$effect(() => {
		noLimit = propagationCap === null;
		if (propagationCap !== null) capInput = propagationCap;
	});

	// Issue #451, decision U2: a preset pick from `?/selectNarrationStylePreset` returns
	// `selectedNarrationPresetId` on success, the same "read the last submission" shape
	// `currentImageStyleId` above uses.
	let currentNarrationStyleId = $derived(
		form && 'selectedNarrationPresetId' in form && form.selectedNarrationPresetId !== undefined
			? form.selectedNarrationPresetId
			: data.currentNarrationStyleId
	);
	// A universe's own custom row is "whatever narration_style_id points at that is not
	// one of the shipped presets" - same reasoning as `isCustomActive` above.
	let isCustomNarrationActive = $derived(
		currentNarrationStyleId !== null &&
			!data.narrationStylePresets.some((preset) => preset.id === currentNarrationStyleId)
	);
	// svelte-ignore state_referenced_locally
	let customNarrationOpen = $state(isCustomNarrationActive);
	$effect(() => {
		if (isCustomNarrationActive) customNarrationOpen = true;
	});
	let narrationStyleName = $derived(
		form && 'narrationStyleName' in form && form.narrationStyleName !== undefined
			? form.narrationStyleName
			: data.narrationStyleName
	);
	let narrationStylePromptClause = $derived(
		form && 'narrationStylePromptClause' in form && form.narrationStylePromptClause !== undefined
			? form.narrationStylePromptClause
			: data.narrationStylePromptClause
	);

	let narrationStyleError = $derived(
		form && 'narrationStyleError' in form ? form.narrationStyleError : undefined
	);
</script>

<div id="setup-loremaster-voice" class="flex flex-col gap-4">
	<div class="border-t border-line pt-4">
		<h3 class="text-body font-semibold text-ink">{t.narration.heading}</h3>
		<p class="mt-1 max-w-measure text-body text-ink-2">
			{t.narration.description(data.current.name)}
		</p>

		<!-- Issue #451, decision U2: the picker's own card shape, copied from the image
	     style grid above with one substitution - an example sentence in place of the
	     example image, since a voice has nothing to show but something to read aloud.
	     Issue #796 (DECISIONS.md "Round twenty-one", Y6): the sentence is body size,
	     never italic - a caption-sized quote was unreadable for a sample that is the
	     entire pitch of the card - and it reads in `data.locale`, the same signed-in
	     reader's locale the card's name/description already coalesce through
	     `listNarrationStylePresets` (queries/narration.ts), which now does the same
	     for `example_sentence` via `narration_style_label`. Picking a preset posts
	     `?/selectNarrationStylePreset`, which only ever points
	     universe.narration_style_id at the shipped row (queries/narration.ts's
	     selectUniverseNarrationStylePreset) - it never copies the preset's clause
	     anywhere, so an improved preset improves every world that chose it. -->
		<fieldset class="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
			<legend class="sr-only">{t.narration.pickerLegend}</legend>
			<form
				method="POST"
				action="?/selectNarrationStylePreset"
				class="contents"
				use:enhance={() => {
					applyingNarrationStylePreset = true;
					return async ({ update }) => {
						await update();
						applyingNarrationStylePreset = false;
					};
				}}
			>
				{#each data.narrationStylePresets as preset (preset.id)}
					<label
						class="flex cursor-pointer flex-col overflow-hidden rounded-lg bg-panel p-3 text-left transition-all hover:-translate-y-0.5 has-checked:bg-selected has-focus-visible:ring-3 has-focus-visible:ring-ring/50 has-checked:forced-colors:outline-2"
					>
						<input
							type="radio"
							name="presetId"
							value={preset.id}
							checked={currentNarrationStyleId === preset.id}
							disabled={applyingNarrationStylePreset}
							class="sr-only"
							onchange={(event) => {
								event.currentTarget.form?.requestSubmit();
							}}
						/>
						<p class="font-serif text-body text-ink-2">
							&ldquo;{preset.exampleSentence}&rdquo;
						</p>
						<span class="mt-2 flex items-center gap-1 text-body font-medium text-ink">
							{preset.name}
							{#if currentNarrationStyleId === preset.id}
								<AcceptMark class="size-3.5 shrink-0 text-ink" />
								<span class="sr-only">{t.narration.selectedLabel}</span>
							{/if}
						</span>
						<span class="mt-0.5 text-meta text-ink-2">{preset.description}</span>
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
					isCustomNarrationActive ? 'bg-selected forced-colors:outline-2' : 'bg-panel'
				]}
				bind:open={customNarrationOpen}
			>
				<summary
					class="flex cursor-pointer list-none items-center gap-1.5 px-3 py-2.5 text-body font-medium text-ink [&::-webkit-details-marker]:hidden"
				>
					<span
						class="text-meta text-ink-2 transition-transform"
						class:rotate-90={customNarrationOpen}
						aria-hidden="true"
					>
						&#9656;
					</span>
					{t.narration.customCard.label}
					{#if isCustomNarrationActive}
						<AcceptMark class="size-3.5 shrink-0 text-ink" />
						<span class="sr-only">{t.narration.selectedLabel}</span>
					{/if}
				</summary>
				<div class="border-t border-line px-3 py-3">
					<p class="text-meta text-ink-2">{t.narration.customCard.hint}</p>
					<form
						method="POST"
						action="?/setNarrationStyle"
						class="mt-3 flex flex-col gap-3"
						use:enhance={() => {
							savingNarrationStyle = true;
							return async ({ update }) => {
								await update();
								savingNarrationStyle = false;
							};
						}}
					>
						<label class="flex flex-col gap-1 text-body text-ink-2">
							{t.narration.nameLabel}
							<Input name="name" value={narrationStyleName} required />
						</label>
						<label class="flex flex-col gap-1 text-body text-ink-2">
							{t.narration.promptClauseLabel}

							<Textarea
								name="promptClause"
								rows={2}
								value={narrationStylePromptClause}
								maxlength={MAX_INSTRUCTION_CHARS}
								required
							/>
						</label>
						<Button
							type="submit"
							variant="secondary"
							class="w-fit"
							busy={savingNarrationStyle}
							busyLabel={t.narration.saving}
						>
							{t.narration.save}
						</Button>
					</form>
				</div>
			</details>
		</fieldset>
		{#if narrationStyleError}
			<p class="mt-2 text-body text-danger">{narrationStyleError}</p>
		{/if}
	</div>

	<!-- Issue #437, decision T10: the settings copy check the issue names - a
	     pointer from the corner of the product where a GM reasons about what the
	     Loremaster does to the conversation list where the stored record actually
	     lives (`shell.quickAsk.disclosure`, read in the panel itself before
	     anything is asked, is the primary disclosure). -->
	<div class="border-t border-line pt-4">
		<p class="max-w-measure text-body text-ink-2">{t.loremasterConversations.text}</p>
		<InlineLink href={resolve(`w/${data.current.slug}/ask`)} class="mt-2 inline-block text-body">
			{t.loremasterConversations.link}
		</InlineLink>
	</div>

	<div class="border-t border-line pt-4">
		<div class="flex items-center justify-between gap-4">
			<div>
				<h3 class="text-body font-semibold text-ink">{t.aiToggle.heading}</h3>
				<p class="mt-1 max-w-measure text-body text-ink-2">
					{t.aiToggle.description(data.current.name)}
				</p>
			</div>
			<form
				method="POST"
				action="?/setAiEnabled"
				use:enhance={() => {
					settingAiEnabled = true;
					return async ({ update }) => {
						await update();
						settingAiEnabled = false;
					};
				}}
			>
				<input type="hidden" name="enabled" value={(!aiEnabled).toString()} />
				<Button
					type="submit"
					variant="secondary"
					class={aiEnabled ? 'border-line-2 text-ink-2' : 'border-ink bg-selected text-ink'}
					busy={settingAiEnabled}
					busyLabel={aiEnabled ? t.aiToggle.stoppingWriting : t.aiToggle.resumingWriting}
				>
					{aiEnabled ? t.aiToggle.stopWriting : t.aiToggle.resumeWriting}
				</Button>
			</form>
		</div>
		{#if !aiEnabled && data.notReadYet > 0}
			<p class="mt-3 text-meta text-ink-2" data-not-read-yet>
				{t.aiToggle.waiting(data.notReadYet, data.readingCredits)}
			</p>
		{/if}
		{#if !aiEnabled}
			<!-- Round eleven P2 (#344), and guardrail 4 more than P2: the copilot's hue is
			     the last thing that should announce that the copilot is off. This notice is
			     the theme's own panel and line. -->
			<p class="mt-3 rounded-lg bg-panel px-4 py-3">
				<LoremasterFace
					face="asleep"
					sentence={t.aiToggle.offNotice(data.current.name)}
					size={36}
				/>
			</p>
		{/if}
	</div>

	<div class="border-t border-line pt-4">
		<h3 class="text-body font-semibold text-ink">{t.propagationCap.heading}</h3>
		<p class="mt-1 max-w-measure text-body text-ink-2">
			{t.propagationCap.description(data.current.name, data.ownTextKeys)}
		</p>
		<form
			method="POST"
			action="?/setPropagationCap"
			class="mt-3 flex flex-wrap items-center gap-3"
			use:enhance={() => {
				savingPropagationCap = true;
				return async ({ update }) => {
					await update();
					savingPropagationCap = false;
				};
			}}
		>
			<label class="flex items-center gap-2 text-body text-ink-2">
				{t.propagationCap.capLabel}
				<input
					type="number"
					name="cap"
					min="1"
					step="1"
					bind:value={capInput}
					disabled={noLimit}
					class="h-11 w-20 rounded-md border-[1.5px] border-edge bg-field px-3 text-body text-ink disabled:opacity-50"
				/>
			</label>
			<label class="flex items-center gap-2 text-body text-ink-2">
				<input type="checkbox" name="noLimit" value="true" bind:checked={noLimit} class="h-4 w-4" />
				{t.propagationCap.noLimitLabel}
			</label>
			<Button
				type="submit"
				variant="secondary"
				class="w-fit"
				busy={savingPropagationCap}
				busyLabel={t.propagationCap.saving}
			>
				{t.propagationCap.save}
			</Button>
			{#if form?.message}
				<p class="w-full text-body text-danger">{form.message}</p>
			{/if}
		</form>
		<p class="mt-3 text-meta text-muted">
			{#if propagationCap === null}
				{t.propagationCap.noLimitNotice}
			{:else}
				{@const notice = t.propagationCap.capNotice(propagationCap)}
				{notice.prefix}<b class="text-ink-2">{propagationCap}</b>{notice.suffix}
			{/if}
		</p>
	</div>
</div>
