<!--
	LOR-2283: before an evening. The next session is chosen already, where they stopped is said
	in three lines, what may come out tonight and who to bring are at hand, and one press starts.
-->
<script lang="ts">
	import { SvelteSet } from 'svelte/reactivity';
	import { resolve } from '$app/paths';
	import BookOpenIcon from '@lucide/svelte/icons/book-open';
	import CheckIcon from '@lucide/svelte/icons/check';
	import PlayIcon from '@lucide/svelte/icons/play';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as Select from '#lib/components/ui/select/index.ts';
	import * as Sheet from '#lib/components/ui/sheet/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { lastLines, toBring, type LastEvening } from '#lib/desk/prepare.ts';
	import { reduce } from '#lib/desk/evening.ts';
	import { hiddenSentences, type WorldIndex } from '#lib/desk/world.ts';
	import { dateFormat, messages, type Locale } from '#lib/i18n/index.ts';
	import { ownSessionName } from '#lib/sessions/own-name.ts';
	import Avatar from './Avatar.svelte';
	import Peek from './Peek.svelte';

	let {
		slug,
		index,
		locale,
		sessions,
		next,
		last,
		lastPlaceId,
		recording,
		safe,
		closed,
		recapId,
		open,
		openRules,
		onstart
	}: {
		slug: string;
		index: WorldIndex;
		locale: Locale;
		sessions: { id: string; name: string; ordinal: number }[];
		next: { id: string; name: string; ordinal: number } | null;
		last: LastEvening | null;
		lastPlaceId: string | null;
		recording: boolean;
		safe: boolean;
		/** An evening was just closed on this screen. */
		closed: boolean;
		recapId: string | null;
		open: string | null;
		openRules: string | null;
		onstart: (start: {
			sessionId: string | null;
			number?: number;
			placeId: string | null;
			present: string[];
			record: boolean;
		}) => void;
	} = $props();

	const m = $derived(messages(locale));
	const t = $derived(m.desk.prepare);

	const NEW = 'new';
	const NOWHERE = 'nowhere';
	const newNumber = $derived(Math.max(0, ...sessions.map((one) => one.ordinal)) + 1);
	let chosen = $state<string | null>(null);
	const sessionId = $derived(chosen ?? next?.id ?? NEW);
	const session = $derived(sessions.find((one) => one.id === sessionId));
	const number = $derived(session?.ordinal ?? newNumber);

	const brought = $derived(toBring(index, last, lastPlaceId, session?.id ?? null));
	/** Left behind by a press. */
	const left = new SvelteSet<string>();
	const people = $derived(brought.filter((entry) => entry.kind !== 'place' && !left.has(entry.id)));
	const places = $derived(
		index.entries
			.filter((entry) => entry.kind === 'place')
			.sort((a, b) => a.name.localeCompare(b.name))
	);
	let placeChosen = $state<string | null>(null);
	const startPlace = $derived(
		placeChosen ?? brought.find((entry) => entry.kind === 'place')?.id ?? lastPlaceId ?? NOWHERE
	);
	const placeName = (id: string) => {
		const entry = index.byId.get(id);
		if (!entry) return t.nowhere;
		return safe ? (entry.playersName ?? m.desk.header.covered) : entry.name;
	};

	const lines = $derived(lastLines(index, last, t, safe));
	const nextDate = $derived(last ? reduce(last.actions).nextDate : '');
	const hidden = $derived(
		safe
			? []
			: [...people, ...brought.filter((entry) => entry.kind === 'place')]
					.flatMap((entry) => hiddenSentences(entry).map((sentence) => ({ entry, sentence })))
					.slice(0, 6)
	);
	const empty = $derived(index.entries.every((entry) => entry.kind === 'session'));

	let peek = $state<{ entry: string | null; page: string | null } | null>(null);
	$effect(() => {
		const entry = open ? index.bySlug.get(open) : undefined;
		if (entry) peek = { entry: entry.id, page: null };
		else if (openRules) peek = { entry: null, page: openRules };
	});

	function start(record: boolean) {
		onstart({
			sessionId: sessionId === NEW ? null : sessionId,
			...(sessionId === NEW ? { number: newNumber } : {}),
			placeId: startPlace === NOWHERE ? null : startPlace,
			present: people.filter((entry) => entry.kind === 'character').map((entry) => entry.id),
			record
		});
	}

	function toggle(id: string) {
		if (!left.delete(id)) left.add(id);
	}
</script>

<div class="mx-auto flex h-full min-h-0 w-full max-w-[90rem] flex-col gap-3 overflow-y-auto">
	{#if closed}
		<Notice tone="ok" role="status">
			{t.closed}
			{#if recapId}
				<a
					class="ml-2 font-semibold underline underline-offset-4"
					href={resolve(`w/${slug}/recap/${recapId}`)}
				>
					{t.recap}
				</a>
			{/if}
		</Notice>
	{/if}
	<header class="flex flex-wrap items-center gap-3">
		<h1 class="font-display text-page-title text-ink">
			{session ? ownSessionName(session.name, locale) : m.desk.session(newNumber)}
		</h1>
		<Select.Root type="single" value={sessionId} onValueChange={(value) => (chosen = value)}>
			<Select.Trigger class="h-11 min-w-40" aria-label={t.session}>
				{session ? ownSessionName(session.name, locale) : t.newSession(newNumber)}
			</Select.Trigger>
			<Select.Content>
				{#each [...sessions].reverse() as one (one.id)}
					<Select.Item value={one.id} label={ownSessionName(one.name, locale)}>
						{ownSessionName(one.name, locale)}
					</Select.Item>
				{/each}
				<Select.Item value={NEW} label={t.newSession(newNumber)}>
					{t.newSession(newNumber)}
				</Select.Item>
			</Select.Content>
		</Select.Root>
		<div class="ml-auto flex flex-wrap items-center gap-2 max-md:w-full">
			{#if recording}
				<Button
					type="button"
					variant="ghost"
					class="min-h-13 max-md:flex-1"
					onclick={() => start(false)}
				>
					{t.startQuiet}
				</Button>
			{/if}
			<Button
				type="button"
				class="min-h-13 gap-2 px-8 text-title max-md:flex-1"
				onclick={() => start(recording)}
			>
				<PlayIcon aria-hidden="true" class="size-5" />
				{recording ? t.startRecord(number) : t.start(number)}
			</Button>
		</div>
	</header>
	{#if nextDate}
		<p class="text-body text-muted">
			{t.next(
				dateFormat(locale, { dateStyle: 'full', timeZone: 'UTC' }).format(
					new Date(`${nextDate}T00:00:00Z`)
				)
			)}
		</p>
	{/if}

	<div class="grid content-start gap-3 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
		<div class="flex min-w-0 flex-col gap-3">
			<section class="rounded-surface bg-panel p-5" aria-labelledby="prepare-stopped">
				<h2 id="prepare-stopped" class="mb-2 font-display text-head text-ink">{t.stopped}</h2>
				{#each lines as line, i (i)}
					<p class="mb-1 max-w-measure font-serif text-prose text-ink" data-stopped>{line}</p>
				{:else}
					<p class="text-prose text-muted">{t.first}</p>
				{/each}
			</section>

			<section class="rounded-surface bg-panel p-5" aria-labelledby="prepare-bring">
				<h2 id="prepare-bring" class="mb-2 font-display text-head text-ink">{t.bring}</h2>
				{#if empty}
					<p class="text-prose text-muted">{t.emptyWorld}</p>
					<Button class="mt-3 min-h-11" variant="secondary" href={resolve(`w/${slug}/entries/new`)}>
						{t.writeFirst}
					</Button>
				{:else}
					{#if !brought.filter((entry) => entry.kind !== 'place').length}
						<p class="mb-2 text-body text-muted">{t.noBring}</p>
					{/if}
					<ul class="flex flex-wrap gap-2">
						{#each brought.filter((entry) => entry.kind !== 'place') as entry (entry.id)}
							{#if !safe || entry.players !== 'none'}
								<li>
									<Button
										type="button"
										variant={left.has(entry.id) ? 'ghost' : 'secondary'}
										class={['min-h-11 gap-2 pl-2', left.has(entry.id) && 'text-muted line-through']}
										aria-pressed={!left.has(entry.id)}
										onclick={() => toggle(entry.id)}
									>
										<Avatar {slug} {entry} {safe} symbol="sm" class="size-8 rounded-md" />
										{safe ? entry.playersName : entry.name}
										{#if !left.has(entry.id)}<CheckIcon aria-hidden="true" class="size-4" />{/if}
									</Button>
								</li>
							{/if}
						{/each}
					</ul>
					<div class="mt-4 flex flex-wrap items-center gap-3">
						<span class="text-body font-semibold text-ink">{t.from}</span>
						<Select.Root
							type="single"
							value={startPlace}
							onValueChange={(value) => (placeChosen = value)}
						>
							<Select.Trigger class="h-11 max-w-full min-w-48" aria-label={t.from}>
								{startPlace === NOWHERE ? t.nowhere : placeName(startPlace)}
							</Select.Trigger>
							<Select.Content>
								<Select.Item value={NOWHERE} label={t.nowhere}>{t.nowhere}</Select.Item>
								{#each places as place (place.id)}
									{#if !safe || place.players !== 'none'}
										<Select.Item value={place.id} label={placeName(place.id)}>
											{placeName(place.id)}
										</Select.Item>
									{/if}
								{/each}
							</Select.Content>
						</Select.Root>
					</div>
				{/if}
			</section>
		</div>

		<div class="flex min-w-0 flex-col gap-3">
			{#if !safe}
				<section class="rounded-surface bg-panel p-5" aria-labelledby="prepare-hidden">
					<h2 id="prepare-hidden" class="mb-2 font-display text-head text-ink">{t.hidden}</h2>
					<ul class="flex flex-col">
						{#each hidden as one, i (i)}
							<li>
								<button
									type="button"
									class="w-full rounded-md py-2 text-left hover:bg-control"
									onclick={() => (peek = { entry: one.entry.id, page: null })}
								>
									<span class="block text-prose text-ink">{one.sentence}</span>
									<span class="text-meta text-muted">{one.entry.name}</span>
								</button>
							</li>
						{:else}
							<li class="text-prose text-muted">{t.noHidden}</li>
						{/each}
					</ul>
				</section>
			{/if}
			{#if index.world.rules.length}
				<section class="rounded-surface bg-panel p-5" aria-labelledby="prepare-rules">
					<h2 id="prepare-rules" class="mb-2 font-display text-head text-ink">{t.rules}</h2>
					<ul class="flex flex-wrap gap-2">
						{#each index.world.rules.slice(0, 8) as page (page.id)}
							<li>
								<Button
									type="button"
									variant="secondary"
									class="min-h-11 gap-2"
									onclick={() => (peek = { entry: null, page: page.id })}
								>
									<BookOpenIcon aria-hidden="true" class="size-4" />
									{page.title}
								</Button>
							</li>
						{/each}
					</ul>
				</section>
			{/if}
		</div>
	</div>
</div>

<Sheet.Root bind:open={() => peek !== null, (value) => (peek = value ? peek : null)}>
	<Sheet.Content
		side="right"
		class="w-full max-w-lg overflow-y-auto"
		showCloseButton={false}
		closeLabel={m.desk.peek.close}
	>
		<Sheet.Title class="sr-only">{t.bring}</Sheet.Title>
		{#if peek}
			<Peek
				{slug}
				{index}
				entry={peek.entry ? (index.byId.get(peek.entry) ?? null) : null}
				page={peek.page}
				{safe}
				present={people.map((entry) => entry.id)}
				placeId={startPlace === NOWHERE ? null : startPlace}
				{locale}
				onopen={(id) => (peek = { entry: id, page: null })}
				onclose={() => (peek = null)}
				onpresence={() => {}}
				ongo={(id) => {
					placeChosen = id;
					peek = null;
				}}
				onnote={() => {}}
				onreveal={() => {}}
				onhide={() => {}}
			/>
		{/if}
	</Sheet.Content>
</Sheet.Root>
