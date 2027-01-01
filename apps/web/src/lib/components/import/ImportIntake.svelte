<script lang="ts">
	/**
	 * The one way notes come in (LOR-1598), on the first screen and in a world's own import
	 * page: a drop zone, and once a file is read, one card with what was found, the format it
	 * is read as, the size, time and cost, and the one button that spends, which says what it
	 * spends. Nothing runs before that press.
	 *
	 * File-first (#790): choosing or dropping a file posts straight to `?/upload`. Without
	 * scripting the file input and its button are there instead.
	 */
	import Cost from '#lib/components/credits/Cost.svelte';
	import { tick, type Snippet } from 'svelte';
	import { enhance } from '$app/forms';
	import UploadIcon from '@lucide/svelte/icons/upload';
	import type { SubmitFunction } from '$app/forms';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { Button, buttonVariants } from '#lib/components/ui/button/index.ts';
	import { Label } from '#lib/components/ui/label/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { Segmented } from '#lib/components/ui/segmented/index.ts';
	import { numberFormat } from '#lib/i18n/intl.ts';
	import PlaybookSelect from '#lib/components/onboarding/PlaybookSelect.svelte';
	import ImportShortfall from './ImportShortfall.svelte';
	import { MAX_IMPORT_UPLOAD_BYTES, MAX_IMPORT_UPLOAD_MB } from '#lib/upload-limits.ts';
	import type { ImportPreview } from '#lib/server/import-flow.ts';
	import { refusalToKeep } from './refusal-to-keep.ts';

	let {
		locale,
		preview = null,
		error = null,
		uploadAccept,
		playbookIds,
		playbookLabels,
		fakeDriverSupported,
		query = '',
		startFields
	}: {
		locale: Locale;
		preview?: ImportPreview | null;
		error?: string | null;
		uploadAccept: string;
		playbookIds: readonly string[];
		playbookLabels: Record<string, string>;
		fakeDriverSupported: readonly string[] | null;
		/** What the page's address carries that an action must keep, ending in `&`. */
		query?: string;
		/** Fields the start step needs beside the upload's own, such as the new world's name. */
		startFields?: Snippet<[ImportPreview]>;
	} = $props();

	const t = $derived(messages(locale).import);

	// "Choose another file" is local: nothing has reached the database at the preview.
	let dropped = $state(false);
	const shown = $derived(dropped ? null : preview);
	// The pages the quoted credits pay for.
	const paid = $derived(shown && shown.estimatedCredits > 0 ? shown.pages - shown.freePages : 0);

	// What can be read now of an import that costs more than there is (LOR-2077).
	const part = $derived(shown?.short?.part ?? null);

	let submitting = $state(false);
	let dragging = $state(false);
	let uploadFormEl: HTMLFormElement | undefined = $state();
	let fileInputEl: HTMLInputElement | undefined = $state();

	// Why the last request did not go: too large (said before it is sent), or a refusal that
	// leaves what is on screen as it was.
	let refusal = $state<string | null>(null);

	const submit: SubmitFunction = ({ formData, cancel }) => {
		const file = formData.get('file');
		refusal =
			file instanceof File && file.size > MAX_IMPORT_UPLOAD_BYTES
				? t.upload.errors.tooLarge(MAX_IMPORT_UPLOAD_MB)
				: null;
		if (refusal) return cancel();
		submitting = true;
		return async ({ result, update }) => {
			refusal = refusalToKeep(result);
			if (refusal === null) {
				await update({ reset: false });
				dropped = false;
			}
			submitting = false;
		};
	};

	// LOR-2091: a choice about a recognised rules page is quoted by the server before anything can
	// be started. The radios are fields of the start form, so Start sends what is on screen, with
	// or without scripting. They are off while a choice is quoted, so choices cannot cross, and the
	// one that was being moved gets the focus back. A refused quote draws them again as the figures
	// on screen have them.
	let requoting = $state(false);
	let reverted = $state(0);
	let startForm: HTMLFormElement | undefined = $state();
	let requoteButton: HTMLButtonElement | undefined = $state();
	const requote: SubmitFunction = () => {
		requoting = true;
		const focused = document.activeElement?.id;
		return async ({ result, update }) => {
			refusal = refusalToKeep(result);
			if (refusal === null) await update({ reset: false });
			else reverted += 1;
			requoting = false;
			await tick();
			if (focused) document.getElementById(focused)?.focus();
		};
	};
	const startOrRequote: SubmitFunction = (input) =>
		input.submitter === requoteButton ? requote(input) : submit(input);
	const rulesPages = $derived(shown?.rulesPages ?? []);
	// LOR-2091: the pages preselected to be kept, and after them those that only may be rules,
	// folded away when there are many.
	const MAYBE_SHOWN = 12;
	const sureRules = $derived(rulesPages.filter((page) => !page.maybe));
	const maybeRules = $derived(rulesPages.filter((page) => page.maybe));
	let maybeOpen = $state(false);
	// Two pages of one title are told apart by where they are.
	const repeatedTitles = $derived(
		new Set(
			rulesPages
				.map((page) => page.title)
				.filter((title, at, titles) => titles.indexOf(title) !== at)
		)
	);
	const chosen = (choice: 'keep' | 'leave') =>
		rulesPages.filter((page) => page.choice === choice).length;

	function onDrop(event: DragEvent): void {
		event.preventDefault();
		dragging = false;
		const files = event.dataTransfer?.files;
		if (!files || files.length === 0 || !fileInputEl) return;
		fileInputEl.files = files;
		uploadFormEl?.requestSubmit();
	}

	/** The catalogue of playbooks is names, except the one that is a phrase. */
	const labels: Record<string, string> = $derived({
		...playbookLabels,
		generic: t.upload.confirm.otherFormat
	});
</script>

<div class="grid gap-4">
	{#if refusal}
		<Notice tone="danger" role="alert">{refusal}</Notice>
	{:else if error && !dropped}
		<Notice tone="danger" role="alert">{error}</Notice>
	{/if}

	{#if !shown}
		<form
			method="POST"
			action="?{query}/upload"
			enctype="multipart/form-data"
			bind:this={uploadFormEl}
			class="grid gap-3"
			use:enhance={submit}
		>
			<label
				for="import-file"
				class={[
					'flex cursor-pointer flex-col items-center gap-2 rounded-surface border-[1.5px] px-6 py-16 text-center transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus',
					dragging ? 'border-ink bg-selected' : 'border-transparent bg-panel'
				]}
				ondragover={(event) => {
					event.preventDefault();
					dragging = true;
				}}
				ondragleave={() => (dragging = false)}
				ondrop={onDrop}
			>
				<UploadIcon class="size-10 text-ink" aria-hidden="true" />
				<span class="font-display text-head text-balance text-ink">
					{t.upload.dropzone.heading}
				</span>
				<span class="text-body text-ink-2">{t.upload.dropzone.hint}</span>
				<span class="max-w-measure text-meta text-ink-2">{t.upload.dropzone.formats}</span>
				<span class="text-meta text-ink-2">{t.upload.sizeLimit(MAX_IMPORT_UPLOAD_MB)}</span>
				<input
					id="import-file"
					bind:this={fileInputEl}
					type="file"
					name="file"
					accept={uploadAccept}
					required
					aria-label={t.existing.fileInputLabel}
					class="sr-only text-body text-ink-2"
					onchange={() => uploadFormEl?.requestSubmit()}
				/>
			</label>
			{#if submitting}
				<p class="text-meta text-muted" role="status">{t.upload.uploading}</p>
			{/if}
			<!-- Without scripting only, and as `noscript` so that it is not there for the instant
			     before the page takes over either. -->
			<noscript>
				<style>
					#import-file {
						position: static;
						width: auto;
						height: auto;
						clip-path: none;
						margin: 0 auto;
					}
				</style>
				<button type="submit" class={buttonVariants()}>{t.upload.uploadButton}</button>
			</noscript>
		</form>
		{#if fakeDriverSupported}
			<p class="text-meta text-muted">{t.upload.noLiveModelNotice}</p>
		{/if}
	{:else}
		<div class="grid gap-6 rounded-surface bg-panel p-5 md:p-8">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<p class="min-w-0 text-body font-semibold break-words text-ink">
					{t.upload.confirm.uploadedSummary(
						shown.fileName,
						numberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(
							shown.fileBytes / 1024
						)
					)}
				</p>
				<Button type="button" variant="ghost" size="sm" onclick={() => (dropped = true)}>
					{t.upload.preview.cancel}
				</Button>
			</div>

			<div class="grid gap-2">
				<h2 class="font-display text-head text-balance text-ink" data-testid="import-recognised">
					{t.upload.confirm.recognised(shown.recognised, shown.documentCount, shown.pictureCount)}
				</h2>
				<!-- The format is Canonry's guess: changing it is for when the guess is wrong. -->
				<details>
					<summary
						class="min-h-11 cursor-pointer py-2.5 text-meta text-ink-2 underline underline-offset-2"
					>
						{t.upload.confirm.wrong}
					</summary>
					<form
						method="POST"
						action="?{query}/confirm"
						class="flex flex-wrap items-end gap-3"
						use:enhance={submit}
					>
						<input type="hidden" name="tempId" value={shown.tempId} />
						<input type="hidden" name="fileName" value={shown.fileName} />
						<input type="hidden" name="fileBytes" value={shown.fileBytes} />
						<div class="grid gap-1">
							<Label for="playbookId">{t.upload.confirm.playbookLabel}</Label>
							{#key shown.playbookId}
								<PlaybookSelect
									playbookId={shown.playbookId}
									{playbookIds}
									playbookLabels={labels}
								/>
							{/key}
						</div>
						<Button type="submit" variant="secondary" size="sm">
							{t.upload.preview.useFormat}
						</Button>
					</form>
				</details>
				{#each shown.notices as notice (notice)}
					<Notice tone="warn" data-testid="import-detected-notice">
						{t.upload.confirm.notice(notice)}
					</Notice>
				{/each}
			</div>

			{#if shown.skipped.length > 0}
				<div class="grid gap-1 text-meta text-ink-2" data-testid="import-skipped">
					<p class="font-semibold">{t.upload.skipped.heading(shown.skipped.length)}</p>
					<ul class="grid gap-0.5">
						{#each shown.skipped as file (file.path)}
							<li class="break-all">{file.path}: {t.upload.skipped.why[file.why]}</li>
						{/each}
					</ul>
				</div>
			{/if}

			{#if shown.blocked !== 'no_documents'}
				<dl class="grid rounded-lg bg-panel-2 px-4 py-2 text-body">
					{#each [[t.upload.estimate.timeLabel, t.upload.estimate.estimatedMinutes(shown.estimatedMinutes)], ...(shown.blocked ? [] : [[t.upload.estimate.costLabel, '']])] as [term, value] (term)}
						<div class="flex items-center justify-between gap-3 py-2">
							<dt class="text-ink-2">{term}</dt>
							<!-- The cost is the figure to see before the button that spends it. -->
							<dd
								class={[
									'font-semibold text-ink tabular-nums',
									term === t.upload.estimate.costLabel && 'flex text-title'
								]}
							>
								{#if term === t.upload.estimate.costLabel}
									<Cost
										credits={shown.estimatedCredits}
										what={messages(locale).credits.paid.importing}
										gate={false}
									/>
								{:else}
									{value}
								{/if}
							</dd>
						</div>
					{/each}
				</dl>
				{#if paid > 0 || shown.freePages > 0 || shown.unchangedCount > 0 || chosen('keep') + chosen('leave') > 0}
					<ul class="grid gap-1 text-meta text-ink-2" data-testid="import-quote">
						{#if paid > 0}
							<li>
								{t.upload.estimate.paidPages(paid)}
								<Cost
									credits={shown.pagePrice}
									what={messages(locale).credits.paid.importing}
									gate={false}
								/>
							</li>
						{/if}
						{#if shown.freePages > 0}
							<li>{t.upload.estimate.freePages(shown.freePages)}</li>
						{/if}
						{#if paid > 0 || shown.freePages > 0}
							<li>
								{t.upload.estimate.pageRule}
								{#if shown.playbookId === 'pdf'}{t.upload.estimate.scanRule}{/if}
							</li>
						{/if}
						{#if shown.unchangedCount > 0}
							<li>{t.upload.estimate.unchangedDocuments(shown.unchangedCount)}</li>
						{/if}
						{#if chosen('keep') > 0}
							<li>{t.upload.rules.kept(chosen('keep'))}</li>
						{/if}
						{#if chosen('leave') > 0}
							<li>{t.upload.rules.left(chosen('leave'))}</li>
						{/if}
					</ul>
				{/if}
			{/if}

			{#if rulesPages.length > 0}
				<div class="grid gap-2" data-testid="import-rules-pages">
					<h3 class="font-display text-head text-ink">{t.upload.rules.heading}</h3>
					<p class="max-w-measure text-meta text-ink-2">{t.upload.rules.intro}</p>
					{#snippet rows(pages: typeof rulesPages)}
						<ul class="grid gap-2">
							{#each pages as page (page.id)}
								<li class="grid justify-items-start gap-2 rounded-lg bg-panel-2 p-4">
									<p id="rules-{page.id}" class="min-w-0 text-body break-words text-ink">
										{page.title}
										{#if repeatedTitles.has(page.title)}
											<span class="block text-meta break-all text-ink-2">{page.path}</span>
										{/if}
									</p>
									{#if page.note}
										<p class="text-meta text-ink-2">{t.upload.rules.note[page.note]}</p>
									{/if}
									<Segmented
										name="rules:{page.id}"
										form="import-start"
										value={page.choice}
										labelledby="rules-{page.id}"
										disabled={requoting}
										class="max-sm:flex max-sm:flex-col max-sm:flex-nowrap max-sm:justify-self-stretch"
										options={page.choices.map((value) => ({
											value,
											label:
												t.upload.rules.choice[value === 'read' && !shown.readable ? 'later' : value]
										}))}
										onchange={() => startForm?.requestSubmit(requoteButton)}
									/>
								</li>
							{/each}
						</ul>
					{/snippet}
					{#key reverted}
						{#if sureRules.length > 0}
							<p class="mt-2 text-meta text-ink-2">{t.upload.rules.sure}</p>
							{@render rows(sureRules)}
						{/if}
						{#if maybeRules.length > MAYBE_SHOWN}
							<details class="mt-2" bind:open={maybeOpen}>
								<summary class="min-h-11 max-w-measure cursor-pointer py-2 text-meta text-ink-2">
									{t.upload.rules.maybe(maybeRules.length)}
								</summary>
								{@render rows(maybeRules)}
							</details>
						{:else if maybeRules.length > 0}
							<p class="mt-2 max-w-measure text-meta text-ink-2">
								{t.upload.rules.maybe(maybeRules.length)}
							</p>
							{@render rows(maybeRules)}
						{/if}
					{/key}
					<noscript>
						<button
							type="submit"
							form="import-start"
							formaction="?{query}/confirm"
							formnovalidate
							class={buttonVariants({ variant: 'secondary', size: 'sm' })}
						>
							{t.upload.rules.update}
						</button>
					</noscript>
				</div>
			{/if}

			{#if shown.unreadCount > 0 && !shown.blocked}
				<Notice tone="info">
					<p>{t.upload.rules.unread(shown.unreadCount)}</p>
					<form method="POST" action="?{query}/turnOn" class="mt-2" use:enhance={submit}>
						<input type="hidden" name="tempId" value={shown.tempId} />
						<input type="hidden" name="playbookId" value={shown.playbookId} />
						<input type="hidden" name="fileName" value={shown.fileName} />
						<input type="hidden" name="fileBytes" value={shown.fileBytes} />
						{#each rulesPages as page (page.id)}
							<input type="hidden" name="rules:{page.id}" value={page.choice} />
						{/each}
						<Button type="submit" variant="secondary" size="sm">{t.upload.turnOn}</Button>
					</form>
				</Notice>
			{/if}

			{#if shown.blocked === 'generation_off'}
				<Notice tone="warn">
					<p>{t.upload.errors.generationOff(labels[shown.playbookId])}</p>
					<form method="POST" action="?{query}/turnOn" class="mt-2" use:enhance={submit}>
						<input type="hidden" name="tempId" value={shown.tempId} />
						<input type="hidden" name="playbookId" value={shown.playbookId} />
						<input type="hidden" name="fileName" value={shown.fileName} />
						<input type="hidden" name="fileBytes" value={shown.fileBytes} />
						{#each rulesPages as page (page.id)}
							<input type="hidden" name="rules:{page.id}" value={page.choice} />
						{/each}
						<Button type="submit" variant="secondary" size="sm">{t.upload.turnOn}</Button>
					</form>
				</Notice>
			{:else if shown.blocked && !error}
				<Notice tone={shown.blocked === 'no_documents' ? 'danger' : 'warn'}>
					{shown.blocked === 'no_documents'
						? t.upload.errors.noDocumentsFound
						: t.upload.errors.needsLiveModel(labels[shown.playbookId])}
				</Notice>
			{:else if shown.generationOff && shown.pages > 0}
				<Notice tone="info">{t.upload.rulesOnly}</Notice>
			{/if}

			{#if shown.short}
				<ImportShortfall
					{locale}
					short={shown.short}
					lead={t.upload.short.over}
					cost={shown.estimatedCredits}
					pages={shown.pages}
				/>
			{/if}

			<form
				id="import-start"
				method="POST"
				action="?{query}/start"
				class="grid gap-3"
				use:enhance={startOrRequote}
				bind:this={startForm}
			>
				<input type="hidden" name="tempId" value={shown.tempId} />
				<input type="hidden" name="playbookId" value={shown.playbookId} />
				<input type="hidden" name="fileName" value={shown.fileName} />
				<input type="hidden" name="fileBytes" value={shown.fileBytes} />
				<input type="hidden" name="quoted" value={part ? part.credits : shown.estimatedCredits} />
				{#if part}
					<input type="hidden" name="partial" value="1" />
					<input type="hidden" name="pages" value={part.pages} />
				{/if}
				{@render startFields?.(shown)}
				<Button
					type="submit"
					class="min-h-13 justify-self-start px-7 max-sm:justify-self-stretch"
					disabled={requoting || shown.blocked !== null || (shown.short !== null && !part)}
					busy={submitting}
					busyLabel={t.upload.estimate.starting}
				>
					{#if part}
						{t.upload.short.read(part.pages)}
					{:else}
						{t.upload.estimate.start}
					{/if}
					{#if part || (!shown.blocked && !shown.short)}
						<Cost
							credits={part ? part.credits : shown.estimatedCredits}
							what={messages(locale).credits.paid.importing}
							gate={false}
						/>
					{/if}
				</Button>
				<!-- What a choice submits the form with. Last, so that Enter in a field still starts. -->
				<button
					bind:this={requoteButton}
					type="submit"
					formaction="?{query}/confirm"
					formnovalidate
					hidden
				>
					{t.upload.rules.update}
				</button>
			</form>
		</div>
	{/if}
</div>
