<script lang="ts">
	/**
	 * Three states on one screen: D1 = C ("detect then confirm", docs/design/DECISIONS.md,
	 * d1-source-selection.html) for upload -> confirm, then D2 = B's estimate card
	 * (d2-estimate-and-progress.html) for confirm -> start. The live feed itself lives on
	 * /onboarding/import/[job], reached only after the explicit "Start import" consent
	 * click below - guardrail 1 extended to spend: no auto-start the instant a file lands.
	 */
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { enhance } from '$app/forms';
	import { messages } from '#lib/i18n/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Label } from '#lib/components/ui/label/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import PlaybookSelect from '#lib/components/onboarding/PlaybookSelect.svelte';
	import { MAX_IMPORT_UPLOAD_BYTES, MAX_IMPORT_UPLOAD_MB } from '#lib/upload-limits.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let t = $derived(messages(data.locale).import.upload);
	// Issue #386 gave the identical input on `/w/[universe]/import` an accessible name and
	// said in `messages.ts` that this one was left without because the shared namespace was
	// out of that issue's scope. It is still an axe critical on this screen, and this issue
	// is already editing this input, so it reads the same one string rather than growing a
	// second key that says the same thing in two places.
	let fileInputLabel = $derived(messages(data.locale).import.existing.fileInputLabel);
	const stage = $derived(form?.stage ?? 'upload');
	// Only one of the three stage forms below is ever rendered at once, so one flag
	// covers all three.
	let submitting = $state(false);
	// Why the last file did not go: too large (said before it is sent) or the server busy.
	let refusal = $state<string | null>(null);
</script>

<svelte:head>
	<title>{t.headTitle(data.universe.name)}</title>
</svelte:head>

<Page width="working" eyebrow={data.universe.name} title={t.heading}>
	<div class="flex flex-col gap-6 px-8 py-16">
		{#if refusal}
			<Notice tone="danger">{refusal}</Notice>
		{:else if form && 'error' in form && form.error}
			<Notice tone="danger">{form.error}</Notice>
		{/if}

		{#if stage === 'upload'}
			<p class="text-body text-ink-2">
				{t.description}
			</p>
			{#if data.fakeDriverSupported}
				<p class="text-body text-muted">
					{t.noLiveModelNotice}
				</p>
			{/if}

			<form
				method="POST"
				action="?universe={data.universe.slug}&/upload"
				enctype="multipart/form-data"
				class="flex flex-col gap-3"
				use:enhance={({ formData, cancel }) => {
					const file = formData.get('file');
					// Checked before anything is sent, so nobody waits for a refused upload.
					refusal =
						file instanceof File && file.size > MAX_IMPORT_UPLOAD_BYTES
							? t.errors.tooLarge(MAX_IMPORT_UPLOAD_MB)
							: null;
					if (refusal) return cancel();
					submitting = true;
					return async ({ result, update }) => {
						// A refusal by size or by load stays on the form, rather than the error page.
						if (result.type === 'error' && (result.status === 413 || result.status === 429)) {
							refusal = result.error.message;
							submitting = false;
							return;
						}
						await update();
						submitting = false;
					};
				}}
			>
				<input type="hidden" name="universe" value={data.universe.slug} />
				<div class="rounded-lg border-[1.5px] border-line-2 bg-panel-2 p-8 text-center">
					<Label class="sr-only" for="import-file">{fileInputLabel}</Label>
					<input
						id="import-file"
						type="file"
						name="file"
						accept={data.uploadAccept}
						required
						class="mx-auto block text-body text-ink-2"
					/>
					<p class="mt-3 text-meta text-ink-2">{t.sizeLimit(MAX_IMPORT_UPLOAD_MB)}</p>
				</div>
				<Button type="submit" class="self-start" busy={submitting} busyLabel={t.uploading}>
					{t.uploadButton}
				</Button>
			</form>
		{:else if form && form.stage === 'confirm'}
			<div class="flex flex-col gap-4 rounded-lg border border-line bg-panel p-5">
				<p class="text-body font-medium text-ink">
					{t.confirm.uploadedSummary(form.fileName, (form.fileBytes / 1024).toFixed(1))}
				</p>
				<div>
					<h2 class="text-title font-semibold text-ink">
						{form.confident
							? t.confirm.detected(data.playbookLabels[form.playbookId])
							: t.confirm.notDetected(data.playbookLabels[form.playbookId])}
					</h2>
					{#if form.detail}
						<p class="mt-1 text-body text-muted">{t.confirm.detail(form.detail)}</p>
					{/if}
					{#each form.notices as notice (notice)}
						<p
							class="mt-2 rounded-md border border-line-2 bg-panel-2 p-3 text-body text-ink"
							data-testid="import-detected-notice"
						>
							{t.confirm.notice(notice)}
						</p>
					{/each}
				</div>

				<form
					method="POST"
					action="?universe={data.universe.slug}&/confirm"
					class="flex flex-col gap-3"
					use:enhance={() => {
						submitting = true;
						return async ({ update }) => {
							await update();
							submitting = false;
						};
					}}
				>
					<input type="hidden" name="universe" value={data.universe.slug} />
					<input type="hidden" name="tempId" value={form.tempId} />
					<input type="hidden" name="fileName" value={form.fileName} />
					<input type="hidden" name="fileBytes" value={form.fileBytes} />

					<Label for="playbookId" class="text-body font-normal text-ink-2">
						{t.confirm.playbookLabel}
					</Label>
					<PlaybookSelect
						playbookId={form.playbookId}
						playbookIds={data.playbookIds}
						playbookLabels={data.playbookLabels}
					/>

					<Button type="submit" class="self-start" busy={submitting} busyLabel={t.confirm.checking}>
						{t.confirm.continueButton}
					</Button>
				</form>
			</div>
		{:else if form && form.stage === 'estimate'}
			<div class="flex flex-col gap-4 rounded-lg border border-line bg-panel p-5">
				<h2 class="font-display text-head text-ink">{t.estimate.heading}</h2>
				<p class="text-body text-muted">
					{t.estimate.summary(form.fileName, data.playbookLabels[form.playbookId])}
				</p>

				<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-body">
					<dt class="text-muted">{t.estimate.sizeLabel}</dt>
					<dd class="text-ink">{t.estimate.documentCount(form.documentCount)}</dd>
					<dt class="text-muted">{t.estimate.timeLabel}</dt>
					<dd class="text-ink">
						{t.estimate.estimatedMinutes(form.estimatedMinutes)}
					</dd>
					<dt class="text-muted">{t.estimate.costLabel}</dt>
					<dd class="text-ink">{t.estimate.estimatedCredits(form.estimatedCredits)}</dd>
				</dl>

				<form
					method="POST"
					action="?universe={data.universe.slug}&/start"
					class="flex gap-3"
					use:enhance={() => {
						submitting = true;
						return async ({ update }) => {
							await update();
							submitting = false;
						};
					}}
				>
					<input type="hidden" name="universe" value={data.universe.slug} />
					<input type="hidden" name="tempId" value={form.tempId} />
					<input type="hidden" name="playbookId" value={form.playbookId} />
					<input type="hidden" name="fileName" value={form.fileName} />
					<input type="hidden" name="fileBytes" value={form.fileBytes} />
					<Button type="submit" busy={submitting} busyLabel={t.estimate.starting}>
						{t.estimate.startButton}
					</Button>
				</form>
			</div>
		{/if}
	</div>
</Page>
