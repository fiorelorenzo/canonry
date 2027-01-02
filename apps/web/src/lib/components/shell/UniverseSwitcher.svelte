<script lang="ts">
	/**
	 * A2 = A: universe switcher on top of the fixed sidebar. Expanding it shows
	 * precedence in place (SPEC.md 4.1): a derived universe's row carries which
	 * universe it reads from underneath its own canon, and every row carries its own
	 * entity count, so the switcher is never decorative.
	 *
	 * A disclosure, not a listbox: activating a row navigates to a different page
	 * (the ARIA "menu" pattern), it does not select a value in place, so plain links
	 * inside a toggled region are the correct and simplest accessible shape here.
	 *
	 * The current universe's row is `aria-current="true"` and not `"page"` (#724). Those
	 * announce differently, "current" against "current page", and the row's href is the
	 * universe home while the switcher opens from every page inside that universe, so on
	 * `/w/<slug>/entries` the row was telling a screen reader it was the current page while
	 * pointing somewhere else. `page` is the wrong vocabulary for the set as well: ARIA
	 * defines it as the current page within a set of pages, and this is a set of universes,
	 * so `true`, "the current item within a set", is what the row means on every route.
	 * Four other places in this app already spell it that way for the same shape.
	 *
	 * Issue #141, I3 = B: `current` is nullable - the same component serves the shell's
	 * account mode, with no universe selected: its trigger reads "All universes" and its
	 * panel offers that list too. A new universe is offered from both (LOR-1607).
	 *
	 * The world being read stands first, the list scrolls under a search once there are
	 * more than `SEARCH_FROM`, and "new" and "all" are pinned under it (LOR-2266).
	 *
	 * RD7, LOR-2287: the trigger is the world's initial and name, and on a derived world what it
	 * is; on the closed rail it is the initial (the mark with no world), named by a tooltip, and
	 * the panel opens beside the rail. The closed look is `rail-closed:`. Its right end leaves
	 * the room of the rail's fold button.
	 * In the phone's sheet (`inline`) the panel takes the sheet's room instead of opening
	 * a box inside it.
	 */
	import CheckIcon from '@lucide/svelte/icons/check';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import XIcon from '@lucide/svelte/icons/x';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { Input } from '#lib/components/ui/input/index.ts';
	import Mark from '#lib/components/brand/Mark.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { isDismissKey } from '#lib/keys.ts';
	import { cn } from '#lib/utils/cn.ts';
	import { monogram } from './monogram.ts';
	import RailTip from './RailTip.svelte';
	import WorldRow from './WorldRow.svelte';
	import type { UniverseSummary } from './types';

	let {
		current,
		universes,
		locale,
		compact = false,
		inline = false,
		open = $bindable(false)
	}: {
		current: UniverseSummary | null;
		universes: UniverseSummary[];
		locale: Locale;
		/** The rail is closed, so the trigger is named by a tooltip. */
		compact?: boolean;
		inline?: boolean;
		open?: boolean;
	} = $props();

	/** More worlds than this and a search stands over the list. */
	const SEARCH_FROM = 6;

	const t = $derived(messages(locale).universe.switcher);
	const name = $derived(current ? current.name : t.allUniverses);
	/** The head is narrow: a name of up to some eighteen letters stands whole, set smaller the
	 * longer it is, and only past that is it cut. */
	const nameSize = $derived(
		name.length <= 12 ? 'text-title' : name.length <= 15 ? 'text-body' : 'text-meta'
	);

	let query = $state('');
	let searchEl: HTMLInputElement | null = $state(null);
	const ordered = $derived(
		current ? [current, ...universes.filter((universe) => universe.id !== current.id)] : universes
	);
	const shown = $derived(
		query.trim()
			? ordered.filter((universe) =>
					universe.name.toLocaleLowerCase(locale).includes(query.trim().toLocaleLowerCase(locale))
				)
			: ordered
	);
	// The list opens at its top with the search empty, and a desktop types into it at once.
	$effect(() => {
		if (!open) {
			query = '';
			return;
		}
		if (!inline) searchEl?.focus();
	});

	function openFirst(event: KeyboardEvent): void {
		const first = shown[0];
		if (event.key !== 'Enter' || !first) return;
		event.preventDefault();
		close();
		void goto(resolve(`w/${first.slug}`));
	}

	let triggerEl: HTMLButtonElement | undefined = $state();
	let panelEl: HTMLDivElement | undefined = $state();

	// The rail and the phone's sheet can both be mounted.
	const uid = $props.id();
	const panelId = `universe-switcher-panel-${uid}`;

	function close(): void {
		open = false;
		triggerEl?.focus();
	}

	function onWindowKeydown(event: KeyboardEvent): void {
		if (open && isDismissKey(event)) close();
	}

	function onWindowPointerdown(event: PointerEvent): void {
		if (!open) return;
		const target = event.target as Node;
		if (panelEl?.contains(target) || triggerEl?.contains(target)) return;
		open = false;
	}
</script>

<svelte:window onkeydown={onWindowKeydown} onpointerdown={onWindowPointerdown} />

{#snippet trigger(props: Record<string, unknown>)}
	<button
		{...props}
		bind:this={triggerEl}
		type="button"
		class={cn(
			'flex min-h-14 w-full items-center gap-2 overflow-hidden rounded-lg pl-1 text-left hover:bg-frame rail-closed:pl-2',
			// The fold button's icon stands in this room, its wider hit area over the chevron's.
			inline ? 'pr-2' : 'pr-8 rail-closed:pr-2'
		)}
		aria-haspopup="true"
		aria-expanded={open}
		aria-controls={panelId}
		onclick={() => (open = !open)}
	>
		{#if current}
			<span
				class="grid size-9 shrink-0 place-items-center rounded-md bg-primary font-serif text-title font-bold text-primary-foreground"
				aria-hidden="true"
			>
				{monogram(current.name, locale)}
			</span>
		{:else}
			<span class="flex-none"><Mark size={36} /></span>
		{/if}
		<span class="flex min-w-0 flex-1 items-center gap-0.5 rail-closed:sr-only">
			<span class="min-w-0">
				<span class={cn('block truncate font-serif font-semibold text-ink', nameSize)} title={name}>
					{name}
				</span>
				{#if current?.kind === 'derived'}
					<span class="block truncate text-meta text-muted">{t.derivedBadge}</span>
				{/if}
			</span>
			<ChevronDownIcon class="size-3.5 flex-none text-muted" aria-hidden="true" />
		</span>
	</button>
{/snippet}

<div class="relative">
	<!-- The tooltip names the closed rail's initial; an open rail reads the name itself. -->
	{#if compact}
		<RailTip label={name} disabled={open}>
			{#snippet control(props)}{@render trigger(props)}{/snippet}
		</RailTip>
	{:else}
		{@render trigger({})}
	{/if}

	{#if open}
		<div
			bind:this={panelEl}
			id={panelId}
			class={cn(
				'flex flex-col rounded-lg bg-popover p-2',
				inline
					? 'mt-1 max-h-[55dvh]'
					: 'absolute left-0 z-30 mt-1 max-h-[min(36rem,75dvh)] w-72 float-edge rail-closed:top-0 rail-closed:left-full rail-closed:mt-0 rail-closed:ml-3'
			)}
		>
			{#if !inline}
				<div class="flex items-center justify-between gap-2 py-0.5 pr-0.5 pl-2">
					<p class="text-title font-semibold text-ink">{t.heading}</p>
					<button
						type="button"
						class="grid size-8 place-items-center rounded-md text-ink hover:bg-panel-2"
						aria-label={t.closeLabel}
						onclick={close}
					>
						<XIcon class="size-4" aria-hidden="true" />
					</button>
				</div>
			{/if}
			{#if universes.length > SEARCH_FROM}
				<Input
					bind:ref={searchEl}
					bind:value={query}
					type="search"
					class="mt-1 shrink-0"
					aria-label={t.searchLabel}
					placeholder={t.searchLabel}
					autocomplete="off"
					onkeydown={openFirst}
				/>
			{/if}
			<nav class="flex min-h-0 flex-col" aria-label={t.switchAriaLabel}>
				<ul class="flex min-h-0 flex-col gap-0.5 overflow-y-auto p-1">
					{#each shown as universe (universe.id)}
						<li>
							<!-- #720, A1: the current row and the hover paint the same property, so they are
							     exclusive branches of one ternary: the row that says "you are here" keeps
							     saying it with the pointer on it. `routes/class-directive-conflict.test.ts`
							     holds the inventory of this shape. -->
							<a
								href={resolve(`w/${universe.slug}`)}
								class={cn(
									'flex items-center gap-3 rounded-md px-2 py-2',
									universe.id === current?.id ? 'bg-selected' : 'hover:bg-panel-2'
								)}
								aria-current={universe.id === current?.id ? 'true' : undefined}
								onclick={close}
							>
								<WorldRow {universe} {locale} />
								{#if universe.id === current?.id}
									<CheckIcon class="size-4 shrink-0 text-ink" aria-hidden="true" />
								{/if}
							</a>
						</li>
					{:else}
						<li class="px-2 py-2 text-body text-ink-2">{t.noMatch}</li>
					{/each}
				</ul>
				<div class="mt-3 grid shrink-0 gap-1">
					<Button href={resolve('onboarding')} variant="secondary" onclick={close}>
						<PlusIcon aria-hidden="true" />{t.newUniverse}
					</Button>
					<a
						href={resolve('/')}
						class="rounded-md px-2 py-2 text-body font-medium text-ink hover:bg-panel-2"
						onclick={close}
					>
						{t.allUniverses}
					</a>
				</div>
			</nav>
		</div>
	{/if}
</div>
