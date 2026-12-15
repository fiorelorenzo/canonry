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
	 * Issue #141, I3 = B: `current` is nullable now - the same component serves the
	 * shell's account mode, with no universe selected. Universe mode is unchanged
	 * (the list, nothing else); account mode's trigger reads "All universes" and its
	 * panel adds two rows below the list, "All universes" and "New universe", that
	 * universe mode never shows.
	 */
	import { resolve } from '$app/paths';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { isDismissKey } from '#lib/keys.ts';
	import { cn } from '#lib/utils/cn.ts';
	import type { UniverseSummary } from './types';

	let {
		current,
		universes,
		locale
	}: { current: UniverseSummary | null; universes: UniverseSummary[]; locale: Locale } = $props();

	const t = $derived(messages(locale).universe.switcher);

	let open = $state(false);
	let triggerEl: HTMLButtonElement | undefined = $state();
	let panelEl: HTMLDivElement | undefined = $state();

	const panelId = 'universe-switcher-panel';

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
	<button
		bind:this={triggerEl}
		type="button"
		class="flex w-full items-center justify-between gap-2 rounded-md border border-line bg-panel-2 px-2.5 py-2 text-left hover:border-line-2"
		aria-haspopup="true"
		aria-expanded={open}
		aria-controls={panelId}
		onclick={() => (open = !open)}
	>
		<span class="flex min-w-0 items-center gap-2">
			<span class="truncate text-body font-semibold text-ink">
				{current ? current.name : t.allUniverses}
			</span>
			{#if current?.kind === 'derived'}
				<!-- Round eleven P2 (#344): a derived universe is a player-facing copy, which
				     has nothing to do with the copilot, so this badge wears the theme's own
				     panel and line. -->
				<span
					class="shrink-0 rounded-full border border-line-2 bg-panel px-1.5 py-0.5 text-label font-semibold tracking-wide text-ink-2 uppercase"
				>
					{t.derivedBadge}
				</span>
			{/if}
		</span>
		<span aria-hidden="true" class="shrink-0 text-muted">{open ? '▴' : '▾'}</span>
	</button>

	{#if open}
		<div
			bind:this={panelEl}
			id={panelId}
			class="absolute right-0 left-0 z-10 mt-1 max-h-96 overflow-y-auto rounded-md border border-line-2 bg-panel shadow-elevated"
		>
			<nav aria-label={t.switchAriaLabel}>
				<ul class="flex flex-col">
					{#each universes as universe (universe.id)}
						<li class="border-b border-line last:border-b-0">
							<!-- #720, A1: these two paint the same property and specificity decides it, not the
							     order they are written in. `.hover\:bg-panel-2:hover` is (0,2,0) against
							     `.bg-accent-bg`'s (0,1,0), so while both could sit on one row the hover rule won
							     whenever it applied, and the row that says "you are here" lost the thing that
							     says it exactly while the pointer was on it: `rgb(243, 231, 213)` resting and
							     `rgb(249, 244, 234)` hovered, identical under the pointer on every computed
							     property to a hovered row that is not current. So they are exclusive branches of
							     one ternary now. The current row wears `bg-accent-bg` in every pointer state and
							     never carries `hover:bg-panel-2` at all, every other row keeps its hover
							     unchanged, and hover says nothing on the current row because `cursor: pointer` is
							     already there and the reader is already on it. Exclusivity is the mechanism and
							     `cn` is not, which is the difference from #717: tailwind-merge deliberately keeps
							     a variant and a bare utility apart, so `cn('bg-panel-2', 'hover:bg-accent-bg')`
							     returns both and the browser still picks. The dot below was not already the
							     answer either: it encodes `kind`, so it is byte-identical on this row and on
							     every other homebrew one.
							     `routes/class-directive-conflict.test.ts` holds the inventory of this shape, and
							     with this row exclusive it is empty. -->
							<a
								href={resolve(`w/${universe.slug}`)}
								class={cn(
									'flex items-start gap-2 px-3 py-2',
									universe.id === current?.id ? 'bg-accent-bg' : 'hover:bg-panel-2'
								)}
								aria-current={universe.id === current?.id ? 'true' : undefined}
								onclick={close}
							>
								<span
									aria-hidden="true"
									class={universe.kind === 'derived'
										? 'mt-1 h-2 w-2 shrink-0 rounded-full border-2 border-accent'
										: 'mt-1 h-2 w-2 shrink-0 rounded-sm bg-accent'}
								></span>
								<span class="min-w-0">
									<span class="block truncate text-body font-medium text-ink">{universe.name}</span>
									<!-- The row takes `bg-accent-bg` when it is the universe you are in, so this
									     line has to clear AA on a tinted surface: `text-ink-2` (#562), not muted. -->
									<span class="block text-meta text-ink-2">
										{universe.kind}
										{#if universe.baseUniverseName}
											&middot; {t.derivedFrom(universe.baseUniverseName)}
										{/if}
										&middot; {t.entryCount(universe.entityCount)}
									</span>
								</span>
							</a>
						</li>
					{/each}
				</ul>
				{#if !current}
					<ul class="flex flex-col border-t border-line-2">
						<li>
							<a
								href={resolve('/')}
								class="block px-3 py-2 text-body font-medium text-ink hover:bg-panel-2"
								onclick={close}
							>
								{t.allUniverses}
							</a>
						</li>
						<li>
							<a
								href={resolve('onboarding')}
								class="block px-3 py-2 text-body font-medium text-accent hover:bg-panel-2"
								onclick={close}
							>
								{t.newUniverse}
							</a>
						</li>
					</ul>
				{/if}
			</nav>
		</div>
	{/if}
</div>
