<script lang="ts" module>
	export interface ImagePickerData {
		universeSlug: string;
		entitySlug: string;
		aiEnabled: boolean;
		/** Nothing is drawn in a world nobody chose a style for (#408). */
		hasImageStyle: boolean;
		assets: { id: string; generated: boolean }[];
		/** What a picture costs, and the model that draws it: null while none is set up. */
		picture: { price: number; model: { provider: string; modelId: string } | null };
	}
</script>

<script lang="ts">
	/**
	 * The editor's image button (#253, #385): pick a width and one of the entry's pictures, or
	 * upload or draw one, and it lands at the caret. Everything else that is done to a picture
	 * is on the entry's pictures page (LOR-2265).
	 */
	import { resolve } from '$app/paths';
	import { refreshAll } from '$app/navigation';
	import Cost from '#lib/components/credits/Cost.svelte';
	import { refreshCredits } from '#lib/components/credits/refresh.ts';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Dialog, DialogContent, DialogTitle } from '#lib/components/ui/dialog/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { Segmented, type SegmentedOption } from '#lib/components/ui/segmented/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { IMAGE_WIDTH_PERCENTS, type ImageWidthPercent } from '#lib/markdown.ts';
	import { MAX_IMAGE_UPLOAD_BYTES, MAX_IMAGE_UPLOAD_MB } from '#lib/upload-limits.ts';
	import { refusalSentence } from '#lib/utils/refusal.ts';
	import RefusedNotice from './RefusedNotice.svelte';

	let {
		open = $bindable(false),
		data,
		locale,
		onPick
	}: {
		open?: boolean;
		data: ImagePickerData;
		locale: Locale;
		onPick: (url: string, widthPercent: ImageWidthPercent) => void;
	} = $props();

	const all = $derived(messages(locale));
	const t = $derived(all.entry.media);
	const uid = $props.id();
	const base = $derived(resolve(`w/${data.universeSlug}/e/${data.entitySlug}/media`));
	const imageUrl = (id: string) => `${base}/${id}`;

	let error = $state<string | null>(null);
	let refused = $state<{ words: string; outOfCredits: boolean } | null>(null);
	/** A drawn picture the GM has not taken yet. */
	let candidate = $state<string | null>(null);
	let busy = $state<'draw' | 'attach' | 'upload' | null>(null);
	let widthChoice = $state<`${ImageWidthPercent}`>('100');
	let uploadInput: HTMLInputElement | undefined;

	const widthOptions = $derived<SegmentedOption[]>(
		IMAGE_WIDTH_PERCENTS.map((percent) => ({
			value: `${percent}`,
			label:
				percent === 33
					? t.inBody.width.third
					: percent === 67
						? t.inBody.width.twoThirds
						: t.inBody.width.full
		}))
	);

	let wasOpen = false;
	$effect(() => {
		if (open && !wasOpen) {
			error = refused = candidate = null;
			widthChoice = '100';
		}
		wasOpen = open;
	});

	function use(id: string): void {
		onPick(imageUrl(id), Number(widthChoice) as ImageWidthPercent);
		open = false;
	}

	/** Always `scene`: a picture in the text is a scene, not a cover. */
	async function draw(): Promise<void> {
		error = refused = null;
		busy = 'draw';
		try {
			const res = await fetch(`${base}/generate`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ feature: 'scene' })
			});
			if (!res.ok) {
				refused = {
					words: await refusalSentence(res, t.inBody.generateFailedWithStatus(res.status)),
					outOfCredits: res.status === 402
				};
				return;
			}
			candidate = ((await res.json()) as { asset: { id: string } }).asset.id;
			await refreshCredits();
		} catch {
			refused = { words: t.inBody.generateFailed, outOfCredits: false };
		} finally {
			busy = null;
		}
	}

	async function take(id: string): Promise<void> {
		error = null;
		busy = 'attach';
		try {
			const res = await fetch(`${base}/attach`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ mediaAssetId: id })
			});
			if (!res.ok) {
				error = await refusalSentence(res, t.inBody.attachFailedWithStatus(res.status));
				return;
			}
			await refreshAll();
			use(id);
		} catch {
			error = t.inBody.attachFailed;
		} finally {
			busy = null;
		}
	}

	async function upload(): Promise<void> {
		const chosen = uploadInput?.files?.[0];
		if (!chosen) return;
		error = null;
		busy = 'upload';
		try {
			if (chosen.size > MAX_IMAGE_UPLOAD_BYTES) {
				error = t.upload.tooLarge(MAX_IMAGE_UPLOAD_MB);
				return;
			}
			const body = new FormData();
			body.set('file', chosen);
			const res = await fetch(`${base}/upload`, { method: 'POST', body });
			if (!res.ok) {
				error = await refusalSentence(res, t.upload.genericUploadFailedWithStatus(res.status));
				return;
			}
			const { id } = (await res.json()) as { id: string };
			await refreshAll();
			use(id);
		} catch {
			error = t.upload.genericUploadFailed;
		} finally {
			busy = null;
			if (uploadInput) uploadInput.value = '';
		}
	}
</script>

<Dialog bind:open>
	<DialogContent
		closeLabel={all.entry.media.studio.dismiss}
		class="flex max-h-[85vh] w-[min(56rem,calc(100vw-2rem))] flex-col overflow-y-auto rounded-surface bg-panel p-0 text-ink sm:max-w-3xl"
	>
		<div class="p-5">
			<DialogTitle class="text-title font-semibold text-ink">{t.inBody.dialogTitle}</DialogTitle>

			{#if !data.aiEnabled}
				<p class="mt-3 rounded-lg bg-panel-2 px-3 py-2 text-body text-ink-2">{t.aiOffBanner}</p>
			{/if}
			{#if error}
				<Notice tone="danger" class="mt-3" role="alert">{error}</Notice>
			{/if}
			{#if refused}
				<RefusedNotice {refused} {locale} />
			{/if}

			<h4 class="mt-4 text-body font-semibold text-ink">{t.inBody.width.heading}</h4>
			<Segmented
				name={`picker-width-${uid}`}
				bind:value={widthChoice}
				options={widthOptions}
				ariaLabel={t.inBody.width.ariaLabel}
				class="mt-2"
			/>

			{#if candidate}
				<h4 class="mt-4 text-body font-semibold text-ink">{t.inBody.generateHeading}</h4>
				<img
					src={imageUrl(candidate)}
					alt={t.generatedBadge}
					class="mt-2 w-64 max-w-full rounded-md"
				/>
				<div class="mt-2 flex gap-2">
					<Button
						size="sm"
						busy={busy === 'attach'}
						busyLabel={t.inBody.inserting}
						onclick={() => candidate && take(candidate)}
					>
						{t.inBody.useThisOne}
					</Button>
					<Button variant="secondary" size="sm" onclick={() => (candidate = null)}>
						{t.inBody.discard}
					</Button>
				</div>
			{/if}

			<h4 class="mt-4 text-body font-semibold text-ink">{t.inBody.existingHeading}</h4>
			{#if data.assets.length === 0}
				<p class="mt-1 text-body text-ink-2">{t.inBody.emptyExisting}</p>
			{:else}
				<div class="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
					{#each data.assets as asset (asset.id)}
						<button
							type="button"
							class="relative cursor-pointer overflow-hidden rounded-lg border-2 border-transparent hover:border-ink"
							aria-label={t.inBody.insertThisImage}
							onclick={() => use(asset.id)}
						>
							<img src={imageUrl(asset.id)} alt="" class="block h-auto w-full" />
							{#if asset.generated}
								<Badge variant="secondary" class="absolute top-1 left-1">{t.generatedBadge}</Badge>
							{/if}
						</button>
					{/each}
				</div>
			{/if}

			<div class="mt-4 pt-2">
				<input
					bind:this={uploadInput}
					type="file"
					accept="image/png,image/jpeg,image/webp"
					class="hidden"
					onchange={upload}
				/>
				<p class="mb-2 text-meta text-muted">{t.upload.limit(MAX_IMAGE_UPLOAD_MB)}</p>
				<div class="flex flex-wrap items-center gap-2">
					<Button
						variant="secondary"
						busy={busy === 'upload'}
						busyLabel={t.upload.uploading}
						onclick={() => uploadInput?.click()}
					>
						{t.upload.button}
					</Button>
					{#if data.aiEnabled && !candidate}
						<Button
							disabled={!data.hasImageStyle || !data.picture.model}
							busy={busy === 'draw'}
							busyLabel={t.inBody.generating}
							onclick={draw}
						>
							{t.inBody.generateButton}
							<Cost credits={data.picture.price} what={all.credits.paid.image} />
						</Button>
						{#if !data.picture.model}
							<p class="text-meta text-ink-2">{t.notConfigured}</p>
						{:else if !data.hasImageStyle}
							<p class="text-meta text-ink-2">
								{t.noStyle.notice}
								<InlineLink href={resolve(`w/${data.universeSlug}/settings/media`)}>
									{t.studio.styleChoose}
								</InlineLink>
							</p>
						{/if}
					{/if}
				</div>
			</div>
		</div>
	</DialogContent>
</Dialog>
