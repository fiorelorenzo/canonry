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
	 * RD7: the trigger carries the mark, the world's name and how many entries it has; on
	 * the closed rail (`compact`) it is the mark alone, named by a tooltip, and the panel
	 * opens beside the rail.
	 */
	import CheckIcon from '@lucide/svelte/icons/check';
	import ChevronsUpDownIcon from '@lucide/svelte/icons/chevrons-up-down';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import XIcon from '@lucide/svelte/icons/x';
	import { resolve } from '$app/paths';
	import Mark from '#lib/components/brand/Mark.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { isDismissKey } from '#lib/keys.ts';
	import { cn } from '#lib/utils/cn.ts';
	import RailTip from './RailTip.svelte';
	import WorldRow from './WorldRow.svelte';
	import type { UniverseSummary } from './types';

	let {
		current,
		universes,
		locale,
		compact = false
	}: {
		current: UniverseSummary | null;
		universes: UniverseSummary[];
		locale: Locale;
		compact?: boolean;
	} = $props();

	const t = $derived(messages(locale).universe.switcher);
	const name = $derived(current ? current.name : t.allUniverses);

	let open = $state(false);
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

<div class="relative">
	<RailTip label={name} disabled={!compact || open}>
		{#snippet control(props)}
			<button
				{...props}
				bind:this={triggerEl}
				type="button"
				class={cn(
					'flex min-h-11 w-full items-center gap-3 rounded-md py-1.5 text-left hover:bg-frame',
					compact ? 'justify-center' : 'px-2'
				)}
				aria-haspopup="true"
				aria-expanded={open}
				aria-controls={panelId}
				onclick={() => (open = !open)}
			>
				<Mark size={32} />
				<span class={compact ? 'sr-only' : 'min-w-0 flex-1'}>
					<span class="block truncate font-serif text-body font-semibold text-ink" title={name}>
						{name}
					</span>
					{#if current}
						<span class="block truncate text-meta text-muted">
							{t.entryCount(current.entityCount)}{#if current.kind === 'derived'}
								&middot; {t.derivedBadge}{/if}
						</span>
					{/if}
				</span>
				{#if !compact}
					<ChevronsUpDownIcon class="size-4 flex-none text-ink-2" aria-hidden="true" />
				{/if}
			</button>
		{/snippet}
	</RailTip>

	{#if open}
		<div
			bind:this={panelEl}
			id={panelId}
			class={cn(
				'absolute z-30 max-h-96 overflow-y-auto rounded-lg bg-popover p-2 float-edge',
				compact ? 'top-0 left-full ml-3 w-72' : 'right-0 left-0 mt-1'
			)}
		>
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
			<nav aria-label={t.switchAriaLabel}>
				<ul class="mt-1 flex flex-col gap-0.5">
					{#each universes as universe (universe.id)}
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
					{/each}
				</ul>
				<div class="mt-3 grid gap-1">
					<Button href={resolve('onboarding')} variant="secondary" onclick={close}>
						<PlusIcon aria-hidden="true" />{t.newUniverse}
					</Button>
					{#if !current}
						<a
							href={resolve('/')}
							class="rounded-md px-2 py-2 text-body font-medium text-ink hover:bg-panel-2"
							onclick={close}
						>
							{t.allUniverses}
						</a>
					{/if}
				</div>
			</nav>
		</div>
	{/if}
</div>
