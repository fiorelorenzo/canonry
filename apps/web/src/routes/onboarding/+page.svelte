<script lang="ts">
	/**
	 * The first screen (LOR-1598): one sentence, or the notes. The sentence becomes the first
	 * entry as written; the name field and the entry's kind are suggested from it and stay the
	 * GM's to change. Both work without scripting and with generation off.
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import * as Select from '#lib/components/ui/select/index.ts';
	import NativeFallback from '#lib/components/ui/native-fallback/native-fallback.svelte';
	import { onMount, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import { messages } from '#lib/i18n/index.ts';
	import { KindCatalogue } from '#lib/kinds.ts';
	import { kindFromWriting } from '#lib/components/entries/kind-signal.ts';
	import ImportIntake from '#lib/components/import/ImportIntake.svelte';
	import { nameFromFile, nameFromSentence } from '#lib/components/onboarding/world-name.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Label } from '#lib/components/ui/label/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import type { ImportPreview } from '#lib/server/import-flow.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let t = $derived(messages(data.locale).import.start);
	const kinds = $derived(new KindCatalogue(data.kinds, data.locale));
	const options = $derived(
		kinds.browsable().map((view) => ({
			key: view.key,
			label: kinds.label(view.key, messages(data.locale).universe.index.filters.typeLabel)
		}))
	);
	const kindChoices = $derived(options.map(({ key, label }) => ({ value: key, label })));

	let sentence = $state(
		untrack(() => (form && 'sentence' in form ? String(form.sentence ?? '') : ''))
	);
	let typedName = $state<string | null>(
		untrack(() => (form && 'name' in form ? String(form.name ?? '') : null))
	);
	let pickedKind = $state<string | null>(null);
	const name = $derived(
		data.world?.name ?? typedName ?? nameFromSentence(sentence) ?? data.defaultName
	);
	const kind = $derived(
		pickedKind ?? kindFromWriting(name, sentence, kinds)?.kind ?? ('place' as const)
	);
	const kindLabel = $derived(options.find((option) => option.key === kind)?.label ?? kind);

	let scripted = $state(false);
	onMount(() => {
		scripted = true;
	});
	let opening = $state(false);
	const submit: SubmitFunction = () => {
		opening = true;
		return async ({ update }) => {
			await update({ reset: false });
			opening = false;
		};
	};

	const query = $derived(data.world ? `universe=${data.world.slug}&` : '');
	// A refused step answers with the preview beside its error, so both shapes carry `stage`.
	const preview = $derived(
		form && 'stage' in form && form.stage === 'preview' ? (form as ImportPreview) : null
	);
	const importError = $derived(form && 'error' in form ? (form.error ?? null) : null);
</script>

<svelte:head>
	<title>{tabTitle(t.headTitle)}</title>
</svelte:head>

<Page width="working" bare title={data.world ? t.headingFor(data.world.name) : t.heading}>
	<header class="pt-4 pb-8 md:pt-10 md:pb-10">
		<h1 class="font-display text-display text-balance break-words text-ink">
			{data.world ? t.headingFor(data.world.name) : t.heading}
		</h1>
		<p class="mt-3 max-w-measure text-prose text-ink-2">{t.intro}</p>
	</header>
	<div class="grid items-start gap-4 pb-10 lg:grid-cols-2">
		<form
			id="first-world"
			method="POST"
			action="?{query}/open"
			class="grid gap-4 rounded-surface bg-panel p-5 sm:p-7"
			use:enhance={submit}
		>
			{#if form && 'openError' in form && form.openError}
				<Notice tone="danger" role="alert">{form.openError}</Notice>
			{/if}
			<div class="grid gap-1.5">
				<Label for="sentence">{t.sentenceLabel}</Label>
				<Textarea
					id="sentence"
					name="sentence"
					rows={3}
					bind:value={sentence}
					placeholder={t.sentencePlaceholder}
					aria-describedby="sentence-hint"
					class="font-serif text-prose"
				/>
				<p id="sentence-hint" class="text-meta text-muted">{t.sentenceHint}</p>
				{#if scripted && !sentence}
					<Button
						type="button"
						variant="ghost"
						size="sm"
						class="-ml-3 justify-self-start"
						onclick={() => (sentence = t.sentencePlaceholder)}
					>
						{t.example}
					</Button>
				{/if}
			</div>

			{#if !data.world}
				<div class="grid gap-1.5">
					<Label for="name">{t.nameLabel}</Label>
					<Input
						id="name"
						name="name"
						required
						bind:value={() => name, (value) => (typedName = value)}
					/>
				</div>
			{/if}

			<div class="grid gap-1.5">
				<Label for="kind">{t.kindLabel}</Label>
				<div data-js-only>
					<Select.Root type="single" bind:value={() => kind, (value) => (pickedKind = value)}>
						<Select.Trigger id="kind" class="w-full max-w-60">{kindLabel}</Select.Trigger>
						<Select.Content>
							{#each options as option (option.key)}
								<Select.Item value={option.key} label={option.label}>{option.label}</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
				</div>
				<NativeFallback name="kind" value={kind} options={kindChoices} label={t.kindLabel} />
			</div>

			{#if name}
				<p class="text-meta text-ink-2">{t.firstEntry(name)}</p>
			{/if}
			<p class="text-meta text-muted">{t.namesNote}</p>
			<Button
				type="submit"
				class="min-h-13 justify-self-start rounded-lg px-7 text-title"
				busy={opening}
				busyLabel={t.opening}
			>
				{data.world ? t.openExisting(data.world.name) : t.open}
			</Button>
		</form>

		<section class="grid gap-4 rounded-surface bg-panel p-5 sm:p-7">
			<h2 class="font-display text-head text-ink">{t.notesHeading}</h2>
			<ImportIntake
				locale={data.locale}
				{preview}
				error={importError}
				uploadAccept={data.uploadAccept}
				playbookIds={data.playbookIds}
				playbookLabels={data.playbookLabels}
				fakeDriverSupported={data.fakeDriverSupported}
				{query}
			>
				{#snippet startFields(shown)}
					{#if !data.world}
						<div class="grid gap-1.5">
							<Label for="worldName">{t.nameLabel}</Label>
							<Input
								id="worldName"
								name="worldName"
								required
								value={typedName ??
									nameFromSentence(sentence) ??
									(nameFromFile(shown.fileName) || data.defaultName)}
							/>
						</div>
					{/if}
				{/snippet}
			</ImportIntake>
			<p class="text-meta text-muted">{t.afterImport}</p>

			{#if !data.world}
				<div class="grid gap-3 pt-4">
					{#if data.preIndexedBase}
						<div class="grid gap-1.5">
							<Button
								type="submit"
								form="first-world"
								formaction="?/preindexed"
								variant="secondary"
								class="justify-self-start"
							>
								{t.preindexed.cta(data.preIndexedBase.name)}
							</Button>
							<p class="text-meta text-muted">{t.preindexed.description}</p>
						</div>
					{/if}
					<Button
						type="submit"
						form="first-world"
						formaction="?/empty"
						variant="ghost"
						class="-ml-4 justify-self-start"
					>
						{t.empty}
					</Button>
				</div>
			{/if}
		</section>
	</div>
</Page>
