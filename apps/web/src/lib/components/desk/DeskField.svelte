<!--
	LOR-2283: the one field at the desk. A bare word finds, a sentence with its verb does, and
	the first row says what Enter will do. What exposes or spends opens a question and waits for a
	deliberate confirm. Results open upward from the field and nothing below them moves.
-->
<script lang="ts">
	import { tick, untrack } from 'svelte';
	import SearchIcon from '@lucide/svelte/icons/search';
	import CloseIcon from '@lucide/svelte/icons/x';
	import Cost from '#lib/components/credits/Cost.svelte';
	import OutOfCredits from '#lib/components/credits/OutOfCredits.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import {
		parseDesk,
		suggest,
		withoutSlash,
		type DeskScene,
		type Intent
	} from '#lib/command/desk.ts';
	import { fold } from '#lib/command/match.ts';
	import {
		hiddenSentences,
		neighbours,
		type IndexedEntry,
		type WorldIndex
	} from '#lib/desk/world.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { cn } from '#lib/utils/cn.ts';
	import type { FastLaneHit } from '#lib/components/table/types.ts';
	import Avatar from './Avatar.svelte';
	import DeskAnswer from './DeskAnswer.svelte';
	import HoldButton from './HoldButton.svelte';
	import Peek from './Peek.svelte';
	import RevealCard from './RevealCard.svelte';
	import type { Panel, Question } from './desk.svelte.ts';
	import Status from './Status.svelte';
	import { lineOf, rowView, type Words } from './words.ts';
	import HiddenRow from './HiddenRow.svelte';

	let {
		slug,
		userId,
		index,
		scene,
		words,
		locale,
		offline,
		lastLines,
		onact,
		onreveal,
		question,
		onpresence,
		onopenclose,
		askPrice,
		partial,
		panel = $bindable(null)
	}: {
		/** What is open above the field. */
		panel?: Panel | null;
		/** What a question for the Loremaster costs, 0 while it is free. */
		askPrice: number;
		slug: string;
		userId: string;
		index: WorldIndex;
		scene: DeskScene;
		words: Words;
		locale: Locale;
		offline: boolean;
		/** Where the party stopped last time, for "dove eravamo". */
		lastLines: string[];
		/** A row that runs at once. */
		onact: (intent: Intent) => void;
		onreveal: (
			entry: IndexedEntry,
			sentence: string | null,
			ticked: { pictures: boolean; marked: boolean; asked: string }
		) => Promise<string | null>;
		/** The world is still being read: what is found so far is not all of it. */
		partial: boolean;
		/** The question a row that asks opens, `null` for a reveal or nothing to ask. */
		question: (intent: Intent) => Question | null;
		onpresence: (id: string, present: boolean) => void;
		/** Whether something is open above the field, for the screen to make room. */
		onopenclose?: (open: boolean) => void;
	} = $props();

	const t = $derived(messages(locale).desk);
	const f = $derived(t.field);

	const draftKey = untrack(() => `canonry:desk-text:${userId}:${slug}`);
	// The examples teach once or twice, then the panel is only what is likely next.
	const usedKey = untrack(() => `canonry:desk-used:${userId}`);
	const EXAMPLES_FOR = 2;
	let used = $state(EXAMPLES_FOR);
	$effect(() => {
		try {
			used = Number(localStorage.getItem(usedKey) ?? 0);
		} catch {
			used = 0;
		}
	});
	function count() {
		used += 1;
		try {
			localStorage.setItem(usedKey, String(used));
		} catch {
			// Storage off: the examples stay.
		}
	}
	function kept(): string {
		try {
			return localStorage.getItem(draftKey) ?? '';
		} catch {
			return '';
		}
	}
	let text = $state(typeof localStorage === 'undefined' ? '' : kept());
	let focused = $state(false);
	/** Something was just done: the room is shown again until the field is asked for anew. */
	let done = $state(false);
	/** The row the GM moved to, by what it does. */
	let moved = $state<string | null>(null);
	let meaning = $state.raw<{ text: string; rows: Intent[] }>({ text: '', rows: [] });
	let input = $state<HTMLInputElement | null>(null);
	let root = $state<HTMLElement | null>(null);

	// What was typed is kept on this device until it is done or cleared.
	$effect(() => {
		const value = text;
		try {
			if (value) localStorage.setItem(draftKey, value);
			else localStorage.removeItem(draftKey);
		} catch {
			// Storage off: the field is all there is.
		}
	});

	const key = (intent: Intent) => JSON.stringify(intent);

	const typed = $derived(text.trim());
	const parsed = $derived(typed ? parseDesk(index, typed, scene) : suggest(index, scene));
	const rows = $derived.by((): Intent[] => {
		const found = parsed.slice(0, 6);
		if (meaning.text === typed) {
			const opened = new Set(found.flatMap((row) => (row.kind === 'open' ? [row.id] : [])));
			found.push(...meaning.rows.filter((row) => row.kind === 'open' && !opened.has(row.id)));
		}
		// The last choice of all, never offered where the players can read the answer.
		if (typed && scene.ai && !scene.safe && !offline) found.push({ kind: 'ask', question: typed });
		return found;
	});
	const at = $derived.by(() => {
		if (moved !== null) {
			const found = rows.findIndex((row) => key(row) === moved);
			if (found !== -1) return found;
		}
		return 0;
	});
	const selected = $derived<Intent | undefined>(rows[at]);
	const view = $derived(typed && selected ? rowView(selected, words) : null);
	const preview = $derived.by(() => {
		const id = view?.entryId;
		return id ? index.byId.get(id) : undefined;
	});
	const open = $derived(panel !== null || (focused && (typed ? rows.length > 0 : !done)));

	$effect(() => {
		onopenclose?.(open);
	});

	// A question by meaning is asked of the server when the copy here finds no name.
	$effect(() => {
		const query = typed;
		if (scene.safe || offline || query.split(/\s+/).length < 3) return;
		if (
			untrack(() =>
				parsed.some((row) => row.kind !== 'open' && row.kind !== 'none' && row.kind !== 'note')
			)
		)
			return;
		const abort = new AbortController();
		const timer = setTimeout(async () => {
			const response = await fetch(`/w/${slug}/table/search?q=${encodeURIComponent(query)}`, {
				signal: abort.signal
			}).catch(() => null);
			if (!response?.ok) return;
			const { hits } = (await response.json()) as { hits: FastLaneHit[] };
			meaning = {
				text: query,
				rows: hits.flatMap((hit): Intent[] =>
					'id' in hit && index.byId.has(hit.id)
						? [
								{
									kind: 'open',
									id: hit.id,
									by: 'text',
									// An entry that is the GM's alone prints none of its text by itself.
									said: index.byId.get(hit.id)!.onlyYou ? '' : (hit.excerpt ?? '')
								}
							]
						: []
				)
			};
		}, 350);
		return () => {
			clearTimeout(timer);
			abort.abort();
		};
	});

	/** The rest of the word being typed: a name, as the world writes it. */
	const ghost = $derived.by(() => {
		if (!typed || text !== text.trimEnd() || panel) return '';
		const word = /(\S+)$/.exec(text)?.[1] ?? '';
		if (word.length < 2) return '';
		const start = fold(word);
		for (const entry of index.entries) {
			if (entry.kind === 'session' || (scene.safe && entry.players === 'none')) continue;
			const name = scene.safe ? (entry.playersName ?? '') : entry.name;
			const hit = name
				.split(/\s+/)
				.find((part) => part.length > word.length && fold(part).startsWith(start));
			if (hit) return hit.slice(word.length);
		}
		return '';
	});

	/** What is typed and not done yet, taken out of the field: closing files it as a note. */
	export function draft(take = false): string {
		const left = text.trim();
		if (take) text = '';
		return left;
	}

	export function focus() {
		input?.focus();
	}

	export async function type(value: string) {
		panel = null;
		done = false;
		moved = null;
		text = value;
		focused = true;
		await tick();
		input?.focus();
		input?.setSelectionRange(value.length, value.length);
	}

	export function openEntry(id: string) {
		panel = { kind: 'entry', id };
		input?.blur();
	}

	export function openRules(page: string) {
		panel = { kind: 'rules', page };
		input?.blur();
	}

	export function openList(list: 'help' | 'hidden' | 'last') {
		panel = { kind: 'list', list };
		input?.blur();
	}

	export function reveal(id: string, sentence: string | null = null) {
		panel = { kind: 'reveal', id, sentence };
		input?.blur();
	}

	export function refused(title: string, cost: number) {
		panel = { kind: 'credits', title, cost };
		input?.blur();
	}

	export function askFor(asked: Question) {
		panel = { kind: 'question', question: asked };
		input?.blur();
	}

	export function answer(asked: string) {
		panel = { kind: 'answer', question: asked };
		input?.blur();
	}

	export function close() {
		panel = null;
		focused = false;
		input?.blur();
	}

	const touch = () => matchMedia('(pointer: coarse)').matches;

	function run(intent: Intent) {
		if (intent.kind !== 'none' && typed) count();
		switch (intent.kind) {
			case 'none':
				return;
			case 'open':
				text = '';
				openEntry(intent.id);
				return;
			case 'rule':
				text = '';
				openRules(intent.pageId);
				return;
			case 'help':
				text = '';
				openList('help');
				return;
			case 'hidden':
				text = '';
				openList('hidden');
				return;
			case 'lastTime':
				text = '';
				openList('last');
				return;
			case 'reveal':
				text = '';
				reveal(intent.id, intent.sentence);
				return;
			case 'ask': {
				const priced = question(intent);
				text = '';
				moved = null;
				if (priced) askFor(priced);
				else answer(intent.question);
				return;
			}
		}
		const asked = question(intent);
		text = '';
		moved = null;
		if (asked) {
			askFor(asked);
			return;
		}
		onact(intent);
		settle();
	}

	function confirmAsked() {
		if (panel?.kind !== 'question') return;
		// Taken first: settling empties the panel the question is read from.
		const { run } = panel.question;
		settle();
		void run();
	}

	/** After a thing is done the screen goes back to the room; a phone's keyboard goes too. */
	function settle() {
		panel = null;
		done = true;
		if (touch()) close();
	}

	function onkeydown(event: KeyboardEvent & { currentTarget: HTMLInputElement }) {
		if (event.isComposing) return;
		// Pressed again out of habit: the field already has the keyboard.
		if (event.key === '/' && !text) {
			event.preventDefault();
		} else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			if (!rows.length) return;
			event.preventDefault();
			const step = event.key === 'ArrowDown' ? 1 : -1;
			moved = key(rows[(at + step + rows.length) % rows.length]);
		} else if (event.key === 'Enter') {
			event.preventDefault();
			// Ctrl and Enter belongs to a question, and an empty field does nothing.
			if (event.ctrlKey || event.metaKey || event.repeat || !typed) return;
			if (selected) run(selected);
		} else if (event.key === 'Escape') {
			event.preventDefault();
			if (panel) settle();
			else if (text) text = '';
			else close();
		} else if (
			(event.key === 'Tab' || event.key === 'ArrowRight') &&
			ghost &&
			event.currentTarget.selectionStart === text.length
		) {
			event.preventDefault();
			text += ghost;
		} else if (event.key === 'z' && (event.ctrlKey || event.metaKey) && !text) {
			event.preventDefault();
			onact({ kind: 'undo' });
		}
	}

	/** A card never stops halfway across the row that adds somebody (LOR-2291): it reaches over
	 * the whole of it. */
	function coverRow(card: HTMLElement) {
		// Its duration would ease the edges too, and be measured halfway.
		card.style.transitionProperty = 'none';
		const fit = () => {
			card.style.left = card.style.minHeight = '';
			const row = document.querySelector('[data-add-row]')?.getBoundingClientRect();
			const field = card.parentElement!.getBoundingClientRect();
			const box = card.getBoundingClientRect();
			if (!row || box.top >= row.bottom) return;
			if (box.left > row.left) card.style.left = `${row.left - field.left}px`;
			if (box.top > row.top) card.style.minHeight = `${box.bottom - row.top}px`;
		};
		const sizes = new ResizeObserver(fit);
		sizes.observe(card);
		// Its arrival moves it a few pixels: measured again once it stands.
		card.addEventListener('animationend', fit);
		return () => {
			sizes.disconnect();
			card.removeEventListener('animationend', fit);
		};
	}

	function outside(event: PointerEvent) {
		if (!root || root.contains(event.target as Node)) return;
		// A press elsewhere leaves a question standing: it is answered on purpose.
		if (panel?.kind === 'question' || panel?.kind === 'reveal' || panel?.kind === 'answer') return;
		panel = null;
		focused = false;
	}

	/** A question is confirmed by Ctrl or Cmd and Enter, never by Enter alone. */
	function confirming(event: KeyboardEvent) {
		if (panel?.kind !== 'question') return;
		if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
			event.preventDefault();
			confirmAsked();
		} else if (event.key === 'Escape') panel = null;
	}

	const hiddenHere = $derived.by(() => {
		if (panel?.kind !== 'list' || panel.list !== 'hidden' || scene.safe) return [];
		const near = [...scene.present, ...(scene.placeId ? [scene.placeId] : [])];
		return near.flatMap((id) => {
			const entry = index.byId.get(id);
			return entry ? hiddenSentences(entry).map((one) => ({ entry, ...one })) : [];
		});
	});

	const panelEntry = $derived(
		panel?.kind === 'entry' || panel?.kind === 'reveal' ? (index.byId.get(panel.id) ?? null) : null
	);
</script>

<svelte:window onpointerdown={outside} onkeydown={confirming} />

<div bind:this={root} class="relative min-w-0 flex-1">
	{#if open}
		<div
			class={cn(
				'absolute bottom-full z-30 mb-2 max-h-[calc(100dvh-9rem)] animate-in overflow-hidden rounded-surface bg-panel-2 float-edge duration-change ease-arrive fade-in-0 slide-in-from-bottom-2',
				// With nothing typed the panel is as wide as its words.
				!panel && !typed ? 'left-0 w-max max-w-full' : 'inset-x-0'
			)}
			data-field-panel
			{@attach panel ? coverRow : undefined}
		>
			{#if panel?.kind === 'reveal' && panelEntry}
				{#key `${panel.id}:${panel.sentence}`}
					<RevealCard
						{slug}
						entry={panelEntry}
						sentence={panel.sentence}
						{offline}
						{locale}
						oncancel={() => (panel = null)}
						onconfirm={async (ticked) => {
							const failed = await onreveal(
								panelEntry!,
								(panel as { sentence: string | null }).sentence,
								ticked
							);
							if (!failed) settle();
							return failed;
						}}
					/>
				{/key}
			{:else if panel?.kind === 'answer' && !scene.safe}
				{#key panel.question}
					<DeskAnswer
						{slug}
						question={panel.question}
						{index}
						{locale}
						price={askPrice}
						onopen={openEntry}
						onrules={openRules}
						onclose={() => (panel = null)}
					/>
				{/key}
			{:else if panel?.kind === 'credits'}
				<div class="p-3">
					<OutOfCredits title={panel.title} cost={panel.cost} upTo>
						{#snippet actions()}
							<Button type="button" variant="ghost" size="sm" onclick={() => (panel = null)}>
								{t.peek.close}
							</Button>
						{/snippet}
					</OutOfCredits>
				</div>
			{:else if panel?.kind === 'question'}
				{@const asked = panel.question}
				<div class="flex flex-col gap-3 p-4 md:p-5" data-question-card>
					<h2 class="font-display text-head text-ink">{asked.title}</h2>
					<p class="max-w-measure text-body text-ink-2">{asked.body}</p>
					<div class="flex flex-wrap items-center gap-2">
						{#snippet words()}
							{asked.confirm}
							{#if asked.cost && asked.cost.credits > 0}
								<Cost credits={asked.cost.credits} what={asked.cost.what} upTo={asked.cost.upTo} />
							{/if}
						{/snippet}
						<!-- What shows or spends is held; the rest is one press. -->
						{#if asked.plain}
							<Button type="button" class="min-h-12 grow md:grow-0" onclick={confirmAsked}>
								{@render words()}
							</Button>
						{:else}
							<HoldButton class="min-h-12 grow md:grow-0" onheld={confirmAsked}>
								{@render words()}
							</HoldButton>
						{/if}
						<Button type="button" variant="ghost" class="min-h-12" onclick={() => (panel = null)}>
							{t.reveal.cancel}
						</Button>
						<span
							class="ml-auto hidden text-meta text-muted md:inline pointer-coarse:hidden"
							aria-hidden="true"
						>
							Ctrl ↵
						</span>
					</div>
				</div>
			{:else if panel?.kind === 'entry' || panel?.kind === 'rules'}
				<Peek
					{slug}
					{index}
					entry={panelEntry}
					page={panel.kind === 'rules' ? panel.page : null}
					safe={scene.safe}
					present={scene.present}
					placeId={scene.placeId}
					{locale}
					onopen={openEntry}
					onclose={() => (panel = null)}
					{onpresence}
					ongo={(id) => {
						panel = null;
						onact({ kind: 'go', placeId: id });
					}}
					onnote={(id) => type(`${index.byId.get(id)!.name}: `)}
					onreveal={(id) => reveal(id)}
					onhide={(id) => onact({ kind: 'hide', id })}
				/>
			{:else if panel?.kind === 'list'}
				<div class="max-h-[min(30rem,60dvh)] overflow-y-auto p-4 md:p-5">
					<div class="mb-2 flex items-center justify-between gap-2">
						<h2 class="font-display text-head text-ink">
							{panel.list === 'help'
								? f.help
								: panel.list === 'hidden'
									? t.side.stillHidden
									: t.prepare.stopped}
						</h2>
						<Button
							type="button"
							variant="ghost"
							size="icon"
							aria-label={t.peek.close}
							onclick={() => (panel = null)}
						>
							<CloseIcon aria-hidden="true" class="size-5" />
						</Button>
					</div>
					{#if panel.list === 'help'}
						<ul class="flex flex-col">
							{#each t.help as [phrase, what] (phrase)}
								<li>
									<Button
										type="button"
										variant="ghost"
										class="min-h-11 w-full justify-between gap-4 px-3 font-normal"
										onclick={() => type(phrase.split(',')[0])}
									>
										<span class="font-semibold">{phrase}</span>
										<span class="text-muted">{what}</span>
									</Button>
								</li>
							{/each}
						</ul>
					{:else if panel.list === 'hidden'}
						{#if !hiddenHere.length}
							<p class="text-body text-muted">{t.prepare.noHidden}</p>
						{/if}
						<ul class="flex flex-col gap-1">
							{#each hiddenHere as one, i (i)}
								<HiddenRow {...one} {locale} onpress={() => reveal(one.entry.id, one.sentence)} />
							{/each}
						</ul>
					{:else}
						{#each lastLines as line, i (i)}
							<p class="mb-1 max-w-measure font-serif text-prose text-ink">{line}</p>
						{:else}
							<p class="text-body text-muted">{t.prepare.first}</p>
						{/each}
					{/if}
				</div>
			{:else}
				<div
					class={typed && preview ? 'md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]' : ''}
				>
					<div class="min-w-0 p-2">
						{#if !typed}
							<p class="px-3 pt-1 pb-1 text-meta font-semibold text-muted">{f.maybe}</p>
						{/if}
						<ul
							class="flex max-h-[min(26rem,52dvh)] flex-col-reverse overflow-y-auto md:flex-col"
							role="listbox"
							id="desk-rows"
							aria-label={f.results}
						>
							{#each rows as row, i (key(row))}
								{@const one = rowView(row, words)}
								{@const Icon = one.icon}
								{@const on = i === at && !!typed}
								<!-- The input keeps the focus: a press runs the row without taking it. -->
								<li
									role="option"
									id="desk-row-{i}"
									aria-selected={on}
									class={[
										'flex min-h-14 cursor-pointer items-center gap-3 rounded-lg px-3 py-2',
										on ? 'bg-primary text-primary-foreground' : 'text-ink hover:bg-control',
										row.kind === 'none' && 'cursor-default'
									]}
									onpointerdown={(event) => event.preventDefault()}
									onclick={() => run(row)}
									onpointermove={() => (moved = key(row))}
									onkeydown={() => {}}
								>
									{#if row.kind === 'open' || row.kind === 'go' || row.kind === 'here'}
										{@const entry = index.byId.get(row.kind === 'go' ? row.placeId : row.id)!}
										<Avatar
											{slug}
											{entry}
											safe={scene.safe}
											symbol="sm"
											class="size-10 rounded-md"
										/>
									{:else}
										<span
											class={[
												'grid size-10 shrink-0 place-items-center rounded-md',
												on ? 'bg-primary-foreground/15' : 'bg-control'
											]}
										>
											<Icon class="size-5" aria-hidden="true" />
										</span>
									{/if}
									<span class="min-w-0 flex-1">
										<span
											class={[
												'line-clamp-2 break-words',
												row.kind === 'open' ? 'font-display text-title' : 'text-title font-semibold'
											]}
										>
											{one.title}
										</span>
										{#if one.detail}
											<span class={['line-clamp-2 text-meta', on ? 'opacity-80' : 'text-muted']}>
												{one.detail}
											</span>
										{/if}
									</span>
									{#if one.does}
										<!-- What is offered before a word is typed says what it does on every row. -->
										<span
											class={[
												'shrink-0 text-meta font-semibold',
												typed ? 'hidden sm:inline' : 'text-muted',
												typed && !on && 'invisible'
											]}
										>
											{one.does}
											{#if on}<span class="pointer-coarse:hidden" aria-hidden="true">↵</span>{/if}
										</span>
									{/if}
								</li>
							{/each}
						</ul>
						{#if partial && typed}
							<p class="px-3 py-2 text-meta text-muted" role="status">{f.rest}</p>
						{/if}
						{#if !typed && used < EXAMPLES_FOR}
							<p class="px-3 pt-2 pb-1 text-meta font-semibold text-muted">{f.try}</p>
							<div class="flex max-w-96 flex-wrap gap-1.5 px-1 pb-1">
								{#each f.examples as example (example)}
									<Button
										type="button"
										variant="secondary"
										class="min-h-11 font-normal"
										onpointerdown={(event: PointerEvent) => event.preventDefault()}
										onclick={() => type(example)}
									>
										{example}
									</Button>
								{/each}
							</div>
						{/if}
					</div>
					{#if preview && typed}
						<div class="m-2 ml-0 hidden flex-col gap-2 rounded-lg bg-panel p-4 md:flex">
							<div class="flex items-center gap-3">
								<Avatar {slug} entry={preview} safe={scene.safe} class="size-16 rounded-md" />
								<div class="min-w-0">
									<p class="font-display text-head break-words text-ink">
										{scene.safe ? preview.playersName : preview.name}
									</p>
									<Status entry={preview} {locale} />
								</div>
							</div>
							<p class="line-clamp-6 font-serif text-prose text-ink">
								{view?.detail && selected?.kind === 'open'
									? view.detail
									: lineOf(preview, scene.safe)}
							</p>
							<ul class="mt-auto flex flex-wrap gap-2">
								{#each neighbours(index, preview.id)
									.filter((one) => one.kind !== 'session' && !one.onlyYou)
									.slice(0, 3) as other (other.id)}
									<li>
										<Button
											type="button"
											variant="secondary"
											class="min-h-11 gap-2 pl-2"
											onpointerdown={(event: PointerEvent) => event.preventDefault()}
											onclick={() => openEntry(other.id)}
										>
											<Avatar
												{slug}
												entry={other}
												safe={scene.safe}
												symbol="sm"
												class="size-8 rounded-md"
											/>
											{other.name}
										</Button>
									</li>
								{/each}
							</ul>
						</div>
					{/if}
				</div>
			{/if}
		</div>
	{/if}

	<div
		class={cn(
			'flex min-h-16 items-center gap-2 rounded-surface bg-control py-1.5 pr-3 pl-4 md:min-h-18',
			focused && 'ring-2 ring-focus ring-inset'
		)}
	>
		{#if view?.verb}
			<span
				class="shrink-0 animate-in rounded-md bg-panel px-3 py-1.5 text-body font-semibold text-ink duration-change fade-in-0 zoom-in-95"
			>
				{view.verb}
			</span>
		{:else}
			<SearchIcon class="size-5 shrink-0 text-muted" aria-hidden="true" />
		{/if}
		<div class="relative min-w-0 flex-1">
			{#if ghost}
				<div
					class="pointer-events-none absolute inset-0 flex items-center overflow-hidden font-serif text-head font-normal whitespace-pre text-muted"
					aria-hidden="true"
				>
					<span class="invisible">{text}</span>{ghost}
				</div>
			{/if}
			<input
				bind:this={input}
				bind:value={text}
				id="desk-field"
				role="combobox"
				aria-expanded={open && !panel}
				aria-controls={open && !panel ? 'desk-rows' : undefined}
				aria-activedescendant={open && !panel && typed && rows.length
					? `desk-row-${at}`
					: undefined}
				aria-label={f.label}
				autocomplete="off"
				spellcheck="false"
				enterkeyhint="go"
				placeholder={f.placeholders[0]}
				class="relative h-12 w-full bg-transparent font-serif text-head font-normal text-ink outline-none placeholder:text-muted"
				{onkeydown}
				oninput={() => {
					// A phone's keyboard names no key, and a paste has none.
					text = withoutSlash(text);
					panel = null;
					moved = null;
					focused = true;
					done = false;
				}}
				onfocus={() => {
					focused = true;
					done = false;
				}}
				onclick={() => {
					focused = true;
					done = false;
				}}
				onblur={() => {
					if (!panel && touch() === false) focused = false;
				}}
			/>
		</div>
		{#if text}
			<Button
				type="button"
				variant="ghost"
				size="icon"
				aria-label={t.peek.close}
				onclick={() => {
					text = '';
					input?.focus();
				}}
			>
				<CloseIcon aria-hidden="true" class="size-5" />
			</Button>
		{:else}
			<kbd
				class="hidden rounded-sm bg-panel px-2 py-0.5 text-meta text-muted md:inline pointer-coarse:hidden"
			>
				/
			</kbd>
		{/if}
	</div>
</div>
