<!--
	LOR-2287: the session to come, or the one being played, as the page's one big card: its name,
	where they stopped, and the press that begins it or leads back to it. Gioca makes the session
	on the press, as the desk's own start does.
-->
<script lang="ts">
	import { ownSessionName } from '#lib/sessions/own-name.ts';
	import PlayIcon from '@lucide/svelte/icons/play';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import Elapsed from '#lib/components/shell/Elapsed.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { dateFormat, messages, type Locale } from '#lib/i18n/index.ts';
	import type { PageData } from '../../../routes/w/[universe]/sessions/$types';
	import CalmScene from './CalmScene.svelte';

	let {
		card,
		restart,
		slug,
		locale,
		ondragover,
		ondrop
	}: {
		card: PageData['card'];
		restart: PageData['restart'];
		slug: string;
		locale: Locale;
		ondragover?: (event: DragEvent) => void;
		ondrop?: (event: DragEvent) => void;
	} = $props();

	const t = $derived(messages(locale).sessions);
	const name = $derived(
		card.session
			? ownSessionName(card.session.name, locale)
			: messages(locale).table.server.sessionName(card.number)
	);
	const day = $derived(
		card.date
			? dateFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(
					new Date(card.date)
				)
			: ''
	);
	const playing = $derived(card.playing);
	const heading = $derived(card.first && !playing ? t.first : name);
	const here = $derived(
		playing ? [playing.place, playing.present.join(', ')].filter(Boolean).join(' · ') : ''
	);
	let starting = $state(false);
</script>

<section
	data-session-stage
	data-session-card
	role={ondrop ? 'group' : undefined}
	class="grid overflow-hidden rounded-surface bg-panel md:min-h-72 md:grid-cols-[minmax(0,1fr)_18.75rem]"
	aria-labelledby="session-card-name"
	{ondragover}
	{ondrop}
>
	<div class="flex min-w-0 flex-col gap-3 p-6 md:p-8">
		{#if playing}
			<p class="text-meta font-semibold text-muted">
				{t.runningSince}
				<Elapsed since={playing.since} />
			</p>
		{:else if day}
			<p class="text-meta font-semibold text-muted first-letter:capitalize">{day}</p>
		{/if}
		<h2
			id="session-card-name"
			class="font-display text-page-title text-balance break-words text-ink"
		>
			{#if card.session && !card.first}
				<a
					href={resolve(`w/${slug}/e/${card.session.slug}`)}
					class="underline-offset-4 hover:underline"
				>
					{heading}
				</a>
			{:else}
				{heading}
			{/if}
		</h2>
		{#if here}
			<p class="max-w-measure font-serif text-title text-ink">{here}</p>
		{:else if card.lines.length}
			<div class="max-w-measure font-serif text-title text-ink">
				{#each card.lines as line, index (index)}
					<p class="line-clamp-3">{line}</p>
				{/each}
			</div>
		{/if}
		{#if restart}
			<p class="text-body text-ink-2">
				{t.restartFrom}
				<a
					href={resolve(`w/${slug}/works/${restart.workSlug}/${restart.id}`)}
					class="inline-flex min-h-11 items-center font-medium text-ink underline underline-offset-4"
				>
					{restart.title}
				</a>
			</p>
		{/if}
		<div class="mt-auto flex flex-wrap gap-2.5 pt-4">
			{#if playing}
				<Button href={resolve(`w/${slug}/table`)} class="min-h-16 px-8 text-title max-md:w-full">
					{t.backToTable}
				</Button>
			{:else}
				<form
					method="POST"
					action="?/play"
					class="max-md:w-full"
					use:enhance={() => {
						starting = true;
						return async ({ update }) => {
							await update();
							starting = false;
						};
					}}
				>
					<input type="hidden" name="session" value={card.session?.id ?? ''} />
					<input type="hidden" name="number" value={card.number} />
					<Button
						type="submit"
						class="min-h-16 w-full px-8 text-title"
						busy={starting}
						busyLabel={t.play}
					>
						<PlayIcon aria-hidden="true" class="size-5!" />
						{t.play}
					</Button>
				</form>
				<Button
					variant="secondary"
					href={resolve(`w/${slug}/table`)}
					class="min-h-16 bg-panel-2 px-8 text-title max-md:w-full"
				>
					{t.prepare}
				</Button>
			{/if}
		</div>
	</div>
	{#if card.cover}
		<img src={card.cover} alt="" class="size-full max-h-96 object-cover max-md:hidden" />
	{:else}
		<CalmScene class="size-full max-md:hidden" />
	{/if}
</section>
