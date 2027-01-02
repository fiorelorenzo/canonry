<script lang="ts">
	/**
	 * The pictures of an entry (LOR-2265): one picture large, its versions in a row under it,
	 * and beside it the one thing to do now: draw a new one, or say what to change. Mounted
	 * once per entry.
	 */
	import OutOfCredits from '#lib/components/credits/OutOfCredits.svelte';
	import BrushIcon from '@lucide/svelte/icons/brush';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import EyeOffIcon from '@lucide/svelte/icons/eye-off';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import UploadIcon from '@lucide/svelte/icons/upload';
	import XIcon from '@lucide/svelte/icons/x';
	import { untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { page } from '$app/state';
	import Cost from '#lib/components/credits/Cost.svelte';
	import LoremasterFace from '#lib/components/loremaster/LoremasterFace.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import { toast } from '#lib/components/ui/toast/index.ts';
	import { MAX_INSTRUCTION_CHARS, MAX_LOOK_CHARS } from '#lib/bounds.ts';
	import { messages } from '#lib/i18n/index.ts';
	import { keyboardScrollable } from '#lib/utils/keyboard-scrollable.ts';
	import { MAX_IMAGE_UPLOAD_BYTES, MAX_IMAGE_UPLOAD_MB } from '#lib/upload-limits.ts';
	import { refusalSentence } from '#lib/utils/refusal.ts';
	import type { Region } from '@canonry/media';
	import type { PageData } from '../../../routes/w/[universe]/e/[slug]/media/$types';
	import Compare from './Compare.svelte';
	import { COVER_RATIO } from './cover-crop.ts';
	import {
		jobs,
		removed,
		removePicture,
		startPictureJob,
		type PictureRequest
	} from './jobs.svelte.ts';
	import { pastedPicture } from './paste.ts';
	import RegionBox from './RegionBox.svelte';
	import StylePicker from './StylePicker.svelte';
	import { versionRow } from './versions.ts';

	let { data, base }: { data: PageData; base: string } = $props();

	const all = $derived(messages(data.locale));
	const m = $derived(all.entry.media);
	const t = $derived(m.studio);

	const imageUrl = (id: string) => `${base}/${id}`;
	const entryUrl = $derived(resolve(`w/${data.universe.slug}/e/${data.entity.slug}`));
	const settingsUrl = $derived(resolve(`w/${data.universe.slug}/settings/media`));

	const versions = $derived(
		versionRow(data.versions).filter((version) => !removed.has(imageUrl(version.id)))
	);

	// ------------------------------------------------------------------ what is shown

	let chosen = $state<string | null>(page.url.searchParams.get('v'));
	const current = $derived(
		versions.find((version) => version.id === chosen) ??
			versions.find((version) => version.id === data.entity.coverAssetId) ??
			versions.findLast((version) => version.attached) ??
			versions.at(-1)
	);
	const parent = $derived(versions.find((version) => version.id === current?.parentId));
	let comparing = $state(false);
	let retouching = $state(false);
	const mayRetouch = $derived(
		data.universe.aiEnabled && data.picture.model !== null && current !== undefined
	);
	const panel = $derived(retouching && mayRetouch && !comparing ? 'retouch' : 'new');

	// ------------------------------------------------------------------ the retouch being asked

	const picked = new SvelteSet<string>();
	let words = $state('');
	let marking = $state(false);
	let region = $state<Region | null>(null);

	const suggestions = $derived([
		...(region ? [t.removeMarked] : []),
		...t.suggestions[data.entity.kind]
	]);
	const instruction = $derived(
		[...suggestions.filter((suggestion) => picked.has(suggestion)), words.trim()]
			.filter(Boolean)
			.join('. ')
	);

	function select(id: string): void {
		chosen = id;
		comparing = false;
		region = null;
		marking = false;
	}

	function endRetouch(): void {
		retouching = false;
		marking = false;
		region = null;
		words = '';
		picked.clear();
	}

	// ------------------------------------------------------------------ drawing

	const job = $derived(jobs.get(base));
	const busy = $derived(job?.state === 'drawing');
	/** The last retouch that gave a picture, to try again. */
	let last = $state<PictureRequest | null>(null);

	// A page reloaded while it draws, or one that lost the answer, waits with the server.
	$effect(() => {
		const drawing = data.drawing;
		const waiting = jobs.get(base);
		if (drawing) {
			if (!waiting || waiting.lost) {
				const known = waiting?.known ?? untrack(() => data.versions.map((version) => version.id));
				jobs.set(base, { state: 'drawing', known });
			}
		} else if (waiting?.state === 'drawing' && !waiting.request) {
			const arrived = data.versions.find((v) => v.generated && !waiting.known.includes(v.id));
			if (arrived) jobs.set(base, { state: 'done', known: waiting.known, assetId: arrived.id });
			else jobs.delete(base);
		}
	});

	$effect(() => {
		if (job?.state !== 'drawing' || job.request) return;
		const timer = setInterval(() => void refreshAll(), 3000);
		return () => clearInterval(timer);
	});

	// The new version is shown once the page has read it.
	$effect(() => {
		if (!job || (job.state !== 'done' && !job.lost)) return;
		const version = versions.find((each) =>
			job.state === 'done'
				? each.id === job.assetId
				: each.generated && !job.known.includes(each.id)
		);
		if (!version) return;
		const { request } = job;
		jobs.delete(base);
		chosen = version.id;
		endRetouch();
		comparing = version.parentId !== null && request?.kind !== 'draw';
		last = request?.kind === 'retouch' ? request : null;
		if (request?.kind === 'draw') written = null;
	});

	function ask(request: PictureRequest): void {
		comparing = false;
		void startPictureJob(
			base,
			request,
			{ ready: t.ready(data.entity.name), reused: t.reused, lost: t.lost },
			data.versions.map((version) => version.id)
		);
	}

	/** What the GM wrote in place of the entry's text, theirs until a picture is drawn from it. */
	let written = $state<string | null>(null);
	const look = $derived(written ?? data.look);

	function draw(): void {
		ask({
			kind: 'draw',
			again: data.versions.some((version) => version.generated),
			...(look.trim() && look.trim() !== data.look ? { words: look.trim() } : {})
		});
	}

	function retouch(): void {
		if (!current || !instruction) return;
		ask({
			kind: 'retouch',
			assetId: current.id,
			instruction,
			...(region ? { region } : {})
		});
	}

	// ------------------------------------------------------------------ what is done to one

	let problem = $state<string | null>(null);
	let saving = $state<'keep' | 'cover' | 'hide' | 'upload' | null>(null);

	async function send(path: string, init: RequestInit): Promise<Response | null> {
		problem = null;
		try {
			const res = await fetch(`${base}/${path}`, init);
			if (res.ok) return res;
			problem = await refusalSentence(res, t.failed(res.status));
		} catch {
			problem = t.offline;
		}
		return null;
	}

	const post = (path: string, body: object) =>
		send(path, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body)
		});

	async function keep(id: string): Promise<void> {
		saving = 'keep';
		if (await post('attach', { mediaAssetId: id })) {
			await refreshAll();
			// Back to the picture alone, where using it as the cover is offered.
			comparing = false;
		}
		saving = null;
	}

	async function toggleCover(): Promise<void> {
		if (!current) return;
		saving = 'cover';
		const cover = data.entity.coverAssetId === current.id ? null : current.id;
		// A cover is one of the entry's pictures, so a draft is kept with it.
		const ready = current.attached || (await post('attach', { mediaAssetId: current.id }));
		if (ready && (await post('cover', { mediaAssetId: cover }))) await refreshAll();
		saving = null;
	}

	async function toggleHidden(): Promise<void> {
		if (!current) return;
		saving = 'hide';
		if (await post('publish', { mediaAssetId: current.id, gmOnly: !current.gmOnly }))
			await refreshAll();
		saving = null;
	}

	function remove(): void {
		// `current` moves on as soon as another is chosen: what is deleted is taken first.
		const doomed = current;
		if (!doomed) return;
		if (data.entity.coverAssetId === doomed.id) return toast(m.delete.refusedCover);
		if (doomed.inBody) return toast(m.delete.refusedInBody);
		const at = versions.indexOf(doomed);
		const next = parent ?? versions[at + 1] ?? versions[at - 1];
		comparing = false;
		endRetouch();
		chosen = next?.id ?? null;
		removePicture(imageUrl(doomed.id), { removed: t.deleted, failed: t.deleteFailed });
	}

	/** Chosen here, the style is the settings' own write, and the GM stays on the picture. */
	const chooseStyle: SubmitFunction =
		() =>
		async ({ result }) => {
			if (result.type === 'success') await refreshAll();
			else problem = all.universe.settings.imageStyle.pickError;
		};

	let uploadInput = $state<HTMLInputElement>();
	let dragging = $state(false);

	async function upload(file: File | undefined | null): Promise<void> {
		if (!file || saving === 'upload') return;
		if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
			problem = m.upload.tooLarge(MAX_IMAGE_UPLOAD_MB);
			return;
		}
		saving = 'upload';
		const body = new FormData();
		body.set('file', file);
		const res = await send('upload', { method: 'POST', body });
		if (res) {
			const { id } = (await res.json()) as { id: string };
			endRetouch();
			await refreshAll();
			select(id);
		}
		saving = null;
		if (uploadInput) uploadInput.value = '';
	}

	function pasted(event: ClipboardEvent): void {
		const file = pastedPicture(event.clipboardData, event.target);
		if (!file) return;
		event.preventDefault();
		void upload(file);
	}

	const carriesFile = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;

	// ------------------------------------------------------------------ the words about it

	const status = $derived(
		!current
			? ''
			: !current.attached
				? t.status.draft
				: current.gmOnly || data.audience === 'never'
					? t.status.hidden
					: data.audience === 'unrevealed'
						? t.status.later
						: current.shown
							? t.status.seen
							: t.status.next
	);
	/** An attached picture the players' copy of a revealed entry does not hold yet. */
	const waitsForReveal = $derived(
		current !== undefined &&
			current.attached &&
			!current.gmOnly &&
			!current.shown &&
			data.audience === 'revealed'
	);
	const isCover = $derived(current !== undefined && data.entity.coverAssetId === current.id);

	/** Under a version: the words that made it. */
	const label = (version: (typeof versions)[number]) =>
		version.id === data.entity.coverAssetId
			? t.coverBadge
			: (version.instruction ?? (version.generated ? t.original : t.uploadedBadge));

	// The frame takes the shown picture's own shape.
	let ratios = $state<Record<string, number>>({});
	const ratio = $derived.by(() => {
		const known = current && ratios[current.id];
		if (known) return known;
		const [w, h] = COVER_RATIO[data.entity.kind].split('/').map(Number) as [number, number];
		return w / h;
	});
	const measure = (id: string) => (event: Event) => {
		const image = event.currentTarget as HTMLImageElement;
		if (image.naturalHeight) ratios[id] = image.naturalWidth / image.naturalHeight;
	};
	// A picture already there when the page wakes up fired its load before anyone listened.
	const measured = (id: string) => (image: HTMLImageElement) => {
		if (image.complete && image.naturalHeight)
			ratios[id] = image.naturalWidth / image.naturalHeight;
	};
</script>

<svelte:window onpaste={pasted} />

{#snippet price()}
	<Cost credits={data.picture.price} what={all.credits.paid.image} />
{/snippet}

<div
	class="flex flex-col gap-3 lg:grid lg:h-full lg:min-h-0 lg:grid-cols-[minmax(0,1fr)_24rem] lg:grid-rows-[minmax(0,1fr)_auto] xl:grid-cols-[minmax(0,1fr)_25.625rem]"
	role="presentation"
	ondragover={(event) => {
		if (!carriesFile(event)) return;
		event.preventDefault();
		dragging = true;
	}}
	ondragleave={(event) => {
		if (!event.currentTarget.contains(event.relatedTarget as Node | null)) dragging = false;
	}}
	ondrop={(event) => {
		if (!carriesFile(event)) return;
		event.preventDefault();
		dragging = false;
		void upload(event.dataTransfer?.files[0]);
	}}
>
	<!-- The picture. -->
	<section
		aria-label={t.title(data.entity.name)}
		class={[
			'relative isolate flex flex-none flex-col overflow-hidden rounded-surface bg-panel lg:col-start-1 lg:row-start-1 lg:h-auto lg:min-h-0',
			current ? 'h-[54svh]' : 'h-[38svh]'
		]}
	>
		{#if current}
			<img
				src={imageUrl(current.id)}
				alt=""
				aria-hidden="true"
				class="pointer-events-none absolute -inset-16 -z-10 size-[calc(100%+8rem)] max-w-none object-cover opacity-70 blur-3xl"
			/>
		{/if}

		<div class="[container-type:size] min-h-0 flex-1">
			<div class="grid size-full place-items-center">
				{#if current}
					<div class="relative" style="width:min(100cqw, {ratio * 100}cqh);aspect-ratio:{ratio}">
						{#if comparing && parent}
							<Compare
								before={imageUrl(parent.id)}
								after={imageUrl(current.id)}
								alt={data.entity.name}
								labels={{ before: t.before, after: t.after, slider: t.slider }}
							/>
						{:else}
							{#key current.id}
								<img
									src={imageUrl(current.id)}
									alt={data.entity.name}
									class="absolute inset-0 size-full animate-in object-cover duration-change ease-arrive fade-in-0"
									onload={measure(current.id)}
									{@attach measured(current.id)}
								/>
							{/key}
							{#if marking && panel === 'retouch' && !busy}
								<RegionBox
									bind:region
									labels={{
										draw: t.markArea,
										box: `${t.markBox}. ${t.markKeys}`,
										corner: t.markCorner
									}}
								/>
							{/if}
						{/if}
					</div>
				{:else}
					<div class="flex max-w-xs flex-col items-center gap-3 px-6 text-center">
						<KindSymbol kind={data.entity.kind} size="lg" />
						<p class="text-body font-semibold text-ink">{t.empty}</p>
						<p class="text-meta text-ink-2 pointer-coarse:hidden">{t.dropHint}</p>
					</div>
				{/if}
			</div>
		</div>

		{#if !comparing}
			<div class="absolute top-3 left-3 max-w-[calc(100%-5rem)] rounded-lg bg-panel px-4 py-2.5">
				<p class="font-display text-title leading-tight [overflow-wrap:anywhere] text-ink">
					{data.entity.name}
				</p>
				{#if current}
					<p class="text-meta text-ink-2" data-picture-status>
						{current.generated ? m.generatedBadge : t.uploadedBadge}. {status}
						{#if waitsForReveal}
							<InlineLink
								href="{resolve(
									`w/${data.universe.slug}/players/reveal/${data.entity.slug}`
								)}?picture={current?.id}"
							>
								{t.reveal}
							</InlineLink>
						{/if}
					</p>
					{#if current.instruction}
						<p class="line-clamp-2 text-meta text-muted">{current.instruction}</p>
					{/if}
				{/if}
			</div>
		{/if}
		<Button
			variant="secondary"
			size="icon"
			class="absolute top-3 right-3 bg-panel"
			href={entryUrl}
			aria-label={t.close}
		>
			<XIcon class="size-5" aria-hidden="true" />
		</Button>

		{#if job && job.state !== 'done'}
			<div
				class="absolute inset-x-3 bottom-3 z-20 mx-auto max-w-md rounded-lg bg-panel px-4 py-3 lg:bottom-24"
				data-picture-job={job.state}
			>
				{#if job.state === 'drawing'}
					<LoremasterFace face="drafting" sentence={t.drawing} size={56} announce />
				{:else if job.error?.outOfCredits}
					<OutOfCredits title={job.error.words} cost={data.picture.price}>
						{#snippet actions()}
							<Button variant="ghost" size="sm" onclick={() => jobs.delete(base)}>
								{t.dismiss}
							</Button>
						{/snippet}
					</OutOfCredits>
				{:else if job.error}
					<div role="alert">
						<LoremasterFace face="sorry" sentence={job.error.words} size={56} />
					</div>
					<div class="mt-2 flex flex-wrap justify-end gap-2">
						<Button variant="ghost" size="sm" onclick={() => jobs.delete(base)}>
							{t.dismiss}
						</Button>
						<Button size="sm" onclick={() => job?.request && ask(job.request)}>
							{t.tryAgain}
							{@render price()}
						</Button>
					</div>
				{/if}
			</div>
		{/if}

		{#if dragging}
			<div
				class="pointer-events-none absolute inset-3 z-30 grid place-items-center rounded-surface border-2 border-primary bg-panel text-title font-semibold text-ink"
			>
				{t.dropHere}
			</div>
		{/if}
	</section>

	<!-- What is done to the shown picture: on it on a wide screen, at the thumb on a phone. -->
	{#if current && panel === 'new' && !busy}
		<div
			role="toolbar"
			aria-label={t.tools}
			class="sticky bottom-0 z-10 flex flex-wrap justify-center gap-1 rounded-lg bg-panel p-1.5 sm:gap-1.5 lg:static lg:col-start-1 lg:row-start-1 lg:mb-4 lg:max-w-[calc(100%-2rem)] lg:self-end lg:justify-self-center max-sm:[&>[data-slot=button]:not([aria-label])]:px-3"
		>
			{#if comparing}
				{#if !current.attached}
					<Button busy={saving === 'keep'} onclick={() => current && keep(current.id)}>
						{t.keep}
					</Button>
				{/if}
				<Button variant="ghost" onclick={() => parent && select(parent.id)}>
					{t.backToBefore}
				</Button>
				{#if last?.kind === 'retouch' && mayRetouch}
					<Button variant="ghost" onclick={() => last && ask(last)}>
						{t.another}
						{@render price()}
					</Button>
				{/if}
				<Button variant="ghost" onclick={() => (comparing = false)}>{t.stopCompare}</Button>
			{:else}
				{#if !current.attached}
					<Button busy={saving === 'keep'} onclick={() => current && keep(current.id)}>
						{t.keep}
					</Button>
				{/if}
				{#if mayRetouch}
					<Button
						variant={current.attached ? 'default' : 'ghost'}
						onclick={() => (retouching = true)}
					>
						<PencilIcon class="size-4" aria-hidden="true" />
						{t.retouch}
					</Button>
				{/if}
				{#if parent}
					<Button variant="ghost" onclick={() => (comparing = true)}>{t.compare}</Button>
				{/if}
				<Button variant="ghost" busy={saving === 'cover'} onclick={toggleCover}>
					{isCover ? t.isCover : t.useCover}
				</Button>
				{#if current.attached}
					<Button
						variant="ghost"
						class="aria-pressed:bg-selected"
						aria-pressed={current.gmOnly}
						busy={saving === 'hide'}
						onclick={toggleHidden}
					>
						<EyeOffIcon class="size-4" aria-hidden="true" />
						{t.onlyYou}
					</Button>
				{/if}
				<Button variant="ghost" size="icon" aria-label={t.delete} title={t.delete} onclick={remove}>
					<Trash2Icon class="size-5" aria-hidden="true" />
				</Button>
			{/if}
		</div>
	{/if}

	<!-- The row of versions. -->
	{#if versions.length > 0}
		<!-- The scroller is its own element, so the row stays a list when it takes the keyboard. -->
		<div
			use:keyboardScrollable={t.versions}
			class="relative flex-none overflow-x-auto lg:col-start-1 lg:row-start-2"
		>
			<ol aria-label={t.versions} class="flex w-max items-center gap-1 p-1.5">
				{#each versions as version, index (version.id)}
					<li class="flex flex-none items-center gap-1">
						{#if index > 0 && version.parentId === versions[index - 1]!.id}
							<ChevronRightIcon class="size-4 text-muted" aria-hidden="true" />
						{:else if index > 0}
							<span class="w-2" aria-hidden="true"></span>
						{/if}
						<button
							type="button"
							class={[
								'relative block h-24 w-22 cursor-pointer overflow-hidden rounded-lg border-3 bg-panel-2',
								// The chosen one is edged in ink; a draft not chosen is dashed, as proposed.
								version.id === current?.id
									? 'border-primary'
									: version.attached
										? 'border-transparent'
										: 'border-dashed border-lore-line'
							]}
							aria-pressed={version.id === current?.id}
							title={version.instruction}
							onclick={() => select(version.id)}
						>
							<img
								src={imageUrl(version.id)}
								alt=""
								loading="lazy"
								class="size-full object-cover object-top"
							/>
							<span
								class="absolute inset-x-1 bottom-1 truncate rounded-sm bg-primary px-1 text-meta font-semibold text-primary-foreground"
							>
								{label(version)}
							</span>
							{#if !version.attached}<span class="sr-only">{t.draftBadge}</span>{/if}
						</button>
					</li>
				{/each}
			</ol>
		</div>
	{/if}

	<!-- The one thing to do now. -->
	<aside
		class="flex flex-col gap-5 rounded-surface bg-panel p-5 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:min-h-0 lg:overflow-y-auto"
	>
		{#if problem}
			<Notice tone="danger" role="alert">{problem}</Notice>
		{/if}

		{#if panel === 'retouch'}
			<h2 class="font-display text-head text-ink">{t.changeHeading}</h2>
			<div class="flex flex-wrap gap-2">
				{#each suggestions as suggestion (suggestion)}
					<Button
						variant="secondary"
						class="bg-panel-2 aria-pressed:bg-primary aria-pressed:text-primary-foreground"
						aria-pressed={picked.has(suggestion)}
						onclick={() =>
							picked.has(suggestion) ? picked.delete(suggestion) : picked.add(suggestion)}
					>
						{suggestion}
					</Button>
				{/each}
			</div>
			<div>
				<h3 class="mb-2 text-meta font-semibold text-muted">{t.markHeading}</h3>
				<Button
					variant="secondary"
					class="bg-panel-2 aria-pressed:bg-primary aria-pressed:text-primary-foreground"
					aria-pressed={marking}
					onclick={() => {
						marking = !marking;
						if (!marking) region = null;
						picked.delete(t.removeMarked);
					}}
				>
					<BrushIcon class="size-4" aria-hidden="true" />
					{t.mark}
				</Button>
				{#if marking}
					<p class="mt-2 text-meta text-ink-2">
						{t.markHint}
						{#if region}
							<button
								type="button"
								class="cursor-pointer font-semibold underline underline-offset-4 pointer-coarse:min-h-11"
								onclick={() => {
									region = null;
									picked.delete(t.removeMarked);
								}}
							>
								{t.unmark}
							</button>
						{/if}
					</p>
				{/if}
			</div>
			<label class="block">
				<span class="mb-2 block text-meta font-semibold text-muted">{t.words}</span>
				<Textarea
					bind:value={words}
					rows={2}
					maxlength={MAX_INSTRUCTION_CHARS - 200}
					placeholder={t.wordsPlaceholder}
					class="bg-panel-2"
				/>
			</label>
			<div
				class="sticky -bottom-5 -mx-5 mt-auto -mb-5 bg-panel p-5 pt-3 max-lg:-bottom-4 max-lg:rounded-b-surface"
			>
				<p class="mb-3 font-display text-body text-ink" aria-live="polite">
					{#if instruction}
						{instruction}.
						<span class="text-muted">{region ? t.onlyMarked : t.rest}</span>
					{:else}
						<span class="text-muted">{t.pickOne}</span>
					{/if}
				</p>
				<div class="flex gap-2">
					<Button
						variant="lore"
						class="min-h-14 flex-1 bg-lore-fill text-on-lore-fill"
						disabled={!instruction}
						{busy}
						onclick={retouch}
					>
						{t.retouch}
						{@render price()}
					</Button>
					<Button variant="secondary" class="min-h-14 bg-panel-2" onclick={endRetouch}>
						{m.cancel}
					</Button>
				</div>
			</div>
		{:else}
			{@const draws = data.universe.aiEnabled}
			<h2 class="font-display text-head text-ink">{draws ? t.newHeading : t.emptyHeading}</h2>
			{#if !draws}
				<p class="text-body text-ink-2">{m.aiOffBanner}</p>
			{:else if !data.picture.model}
				<p class="text-body text-ink-2">{m.notConfigured}</p>
			{:else}
				<label class="block">
					<span class="mb-2 block text-meta font-semibold text-muted">{t.look}</span>
					<Textarea
						bind:value={() => look, (value) => (written = value)}
						rows={5}
						maxlength={MAX_LOOK_CHARS}
						placeholder={t.lookPlaceholder}
						class="bg-panel-2"
					/>
					{#if look.length > MAX_LOOK_CHARS - 100}
						<span class="mt-1 block text-right text-meta text-muted tabular-nums">
							{look.length}/{MAX_LOOK_CHARS}
						</span>
					{/if}
				</label>
				{#if data.style}
					<div>
						<h3 class="mb-2 text-meta font-semibold text-muted">{t.style}</h3>
						<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved above -->
						<a
							href={settingsUrl}
							class="flex items-center gap-3 rounded-lg bg-panel-2 p-2.5 hover:bg-frame-2"
						>
							<!-- eslint-enable svelte/no-navigation-without-resolve -->
							{#if data.style.slug}
								<img
									src="/style-examples/{data.style.slug}/woman.webp"
									alt=""
									class="size-14 rounded-md object-cover object-top"
								/>
							{/if}
							<span class="min-w-0">
								<b class="block text-body text-ink">
									{data.style.name ?? t.styleOwn}{data.style.name === '' ? t.styleNone : ''}
								</b>
								<span class="text-meta text-ink-2">{t.styleSame}</span>
							</span>
						</a>
					</div>
				{:else}
					<form
						method="POST"
						action="{settingsUrl}?/selectImageStylePreset"
						use:enhance={chooseStyle}
					>
						<h3 class="mb-2 text-meta font-semibold text-muted">{t.styleChoose}</h3>
						<StylePicker
							narrow
							styles={data.styles}
							selected={null}
							onchoose={(_id, radio) => radio.form?.requestSubmit()}
							locale={data.locale}
						/>
					</form>
				{/if}
			{/if}

			<div
				class={[
					'-mx-5 mt-auto -mb-5 grid gap-2 bg-panel p-5 pt-3 max-lg:rounded-b-surface lg:sticky lg:-bottom-5',
					!current && 'max-lg:sticky max-lg:-bottom-4'
				]}
			>
				{#if draws && data.picture.model}
					<Button
						variant="lore"
						class="min-h-14 bg-lore-fill text-on-lore-fill"
						disabled={!data.style}
						{busy}
						onclick={draw}
					>
						{t.draw}
						{@render price()}
					</Button>
					{#if !data.style}
						<p class="text-center text-meta text-ink-2">{t.needsStyle}</p>
					{/if}
				{/if}
				<input
					bind:this={uploadInput}
					type="file"
					accept="image/png,image/jpeg,image/webp"
					class="hidden"
					onchange={() => upload(uploadInput?.files?.[0])}
				/>
				<Button
					variant="secondary"
					class="min-h-12 bg-panel-2"
					busy={saving === 'upload'}
					busyLabel={m.upload.uploading}
					onclick={() => uploadInput?.click()}
				>
					<UploadIcon class="size-4" aria-hidden="true" />
					{m.upload.button}
				</Button>
				<p class="text-meta text-muted">
					{m.upload.limit(MAX_IMAGE_UPLOAD_MB)}
				</p>
			</div>
		{/if}
	</aside>
</div>
