<script lang="ts">
	/**
	 * The table's quick actions, each one tap from the page: nothing hides behind "More".
	 * On a phone the bar sticks to the bottom edge, under the thumb, and what a tap opens
	 * (the note, the new place's name, the toast) opens right above it, so nothing has to be
	 * scrolled to. From `md` up it sits under the search. "Who is this" is there only on a
	 * phone: on a wider screen the search field is already in view.
	 */
	import Cost from '#lib/components/credits/Cost.svelte';
	import EyeIcon from '@lucide/svelte/icons/eye';
	import MapPinPlusIcon from '@lucide/svelte/icons/map-pin-plus';
	import NotebookPenIcon from '@lucide/svelte/icons/notebook-pen';
	import SearchIcon from '@lucide/svelte/icons/search';
	import UserPlusIcon from '@lucide/svelte/icons/user-plus';
	import type { Snippet } from 'svelte';
	import { revealTap } from '#lib/components/table/reveal-tap.ts';
	import PlotWarning from '#lib/components/table/PlotWarning.svelte';
	import LoremasterFace from '#lib/components/loremaster/LoremasterFace.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let {
		placeId,
		placeName,
		locale,
		canReveal,
		sessionKept,
		revealing,
		placeKnown,
		placeOnlyYou,
		placePartial,
		placeNamesHeld,
		placePlot,
		npcPending,
		npcPrice,
		locationPending,
		aiOff,
		noteOpen,
		noteKey,
		feedback,
		note,
		onWhoIsThis,
		onNpcHere,
		onReveal,
		onCreateLocation,
		onToggleNote
	}: {
		placeId: string | null;
		placeName: string;
		locale: Locale;
		canReveal: boolean;
		/** The GM keeps the running session: the diary shows nothing of it. */
		sessionKept: boolean;
		revealing: boolean;
		/** The players already know the whole place, so there is nothing left to reveal. */
		placeKnown: boolean;
		/** The place is the GM's alone, so it is never revealed. */
		placeOnlyYou: boolean;
		/** The players know part of the place, so a tap asks before giving them the rest. */
		placePartial: boolean;
		/** Other names of the place a reveal from here would keep back (LOR-2263). */
		placeNamesHeld: number;
		/** LOR-2085: a tap also asks when the reveal would show what may give the plot away. */
		placePlot: string[];
		npcPending: boolean;
		/** What "NPC here" costs, 0 when it costs nothing. */
		npcPrice: number;
		locationPending: boolean;
		/** Generation is off in this world: "NPC here" saves an empty card (guardrail 4). */
		aiOff: boolean;
		noteOpen: boolean;
		/** Changes when the note is asked for another entry, which starts the form again. */
		noteKey: string | null;
		/** What just happened, and the Loremaster while it drafts. */
		feedback: Snippet;
		/** The note form, open when `noteOpen`. */
		note: Snippet;
		onWhoIsThis: () => void;
		onNpcHere: () => void;
		onReveal: (confirmed: boolean) => void;
		/** `false` when it was refused, which keeps the typed name. */
		onCreateLocation: (label: string) => Promise<boolean>;
		onToggleNote: () => void;
	} = $props();

	const t = $derived(messages(locale).table);

	// The question names one place: when the party moves, it starts unasked again.
	const askedAbout = $derived(placeId);
	let askingPlace = $derived.by(() => {
		void askedAbout;
		return false;
	});
	const tap = $derived(revealTap(placePartial, placePlot, placeNamesHeld));

	let locationOpen = $state(false);
	let locationLabel = $state('');

	async function submitLocation(event: SubmitEvent) {
		event.preventDefault();
		const label = locationLabel.trim();
		if (!label) return;
		if (!(await onCreateLocation(label))) return;
		locationLabel = '';
		locationOpen = false;
	}

	/** The question takes the keyboard, on the answer that changes nothing. */
	function focusCancel(node: HTMLElement) {
		node.querySelector<HTMLElement>('[data-cancel]')?.focus();
	}

	/** A form opened by a tap takes the keyboard with it. */
	function focusFirst(node: HTMLElement) {
		(node.querySelector('textarea') ?? node.querySelector('input'))?.focus();
	}

	// Icon over label on a phone, so five fit a thumb's reach; side by side from `md`.
	const ACTION =
		'h-auto min-h-16 w-full flex-col gap-1 px-1 py-1.5 text-meta leading-tight whitespace-normal md:min-h-14 md:flex-row md:gap-2 md:px-4 md:text-body [&_svg]:size-5';
</script>

<div
	class="sticky -bottom-4 z-10 -mx-4 -mb-4 flex flex-col gap-2 rounded-t-surface bg-panel px-3 py-3 max-md:order-last md:static md:mx-0 md:mb-0 md:rounded-none md:bg-transparent md:p-0 md:[--color-control:var(--color-panel)]"
>
	<div class="flex flex-col gap-2 empty:hidden md:order-last">
		{@render feedback()}
	</div>

	{#if locationOpen || noteOpen || (askingPlace && tap.asks)}
		<div class="flex max-h-[60vh] flex-col gap-2 overflow-y-auto md:order-last md:max-h-none">
			{#if askingPlace && tap.asks}
				<div use:focusCancel>
					<Notice tone="warn" role="alert">
						<p>
							{placePartial ? t.who.confirmRevealRest(placeName) : t.who.confirmReveal(placeName)}
						</p>
						<p class="mt-1">{sessionKept ? t.who.diaryKept : t.who.diaryName}</p>
						{#if placeNamesHeld > 0}
							<p class="mt-1">{t.who.namesHeld(placeNamesHeld)}</p>
						{/if}
						<PlotWarning sentences={placePlot} {locale} />
						<div class="mt-2 flex flex-wrap gap-2">
							<Button
								type="button"
								class="h-11"
								onclick={() => {
									askingPlace = false;
									onReveal(tap.confirmed);
								}}
							>
								{t.who.confirm}
							</Button>
							<Button
								type="button"
								variant="secondary"
								class="h-11"
								data-cancel
								onclick={() => (askingPlace = false)}
							>
								{t.who.cancel}
							</Button>
						</div>
					</Notice>
				</div>
			{/if}
			{#if locationOpen}
				<form
					onsubmit={submitLocation}
					use:focusFirst
					class="flex flex-col gap-2 rounded-surface bg-panel p-4"
				>
					<label for="table-location-label" class="text-body font-semibold text-ink">
						{t.dock.nameChildLocation(placeName)}
					</label>
					<Input
						id="table-location-label"
						class="h-11"
						bind:value={locationLabel}
						placeholder={t.dock.locationPlaceholder}
						autocomplete="off"
					/>
					<div class="flex justify-end gap-2">
						<Button
							type="button"
							variant="secondary"
							class="h-11"
							onclick={() => {
								locationOpen = false;
								locationLabel = '';
							}}
						>
							{t.dock.cancel}
						</Button>
						<Button type="submit" class="h-11" busy={locationPending} busyLabel={t.dock.creating}>
							{t.dock.create}
						</Button>
					</div>
				</form>
			{/if}
			{#if noteOpen}
				{#key noteKey}
					<div use:focusFirst>
						{@render note()}
					</div>
				{/key}
			{/if}
		</div>
	{/if}

	<div
		class="grid grid-cols-5 gap-1.5 md:grid-cols-4 md:gap-2"
		role="group"
		aria-label={t.dock.barLabel}
	>
		<Button type="button" variant="secondary" class="{ACTION} md:hidden" onclick={onWhoIsThis}>
			<SearchIcon aria-hidden="true" />
			{t.dock.whoIsThis}
		</Button>
		<!-- No `busy`: its row layout does not fit a phone's tile. -->
		<Button
			type="button"
			class={ACTION}
			disabled={npcPending}
			aria-busy={npcPending || undefined}
			onclick={onNpcHere}
		>
			<UserPlusIcon aria-hidden="true" />
			{npcPending ? t.dock.drafting : t.actionLabels.npcHere}
			{#if npcPrice > 0 && !npcPending}
				<!-- Short of it the card is still saved, empty, so the press goes. -->
				<Cost credits={npcPrice} what={messages(locale).credits.paid.draft} gate={false} />
			{/if}
		</Button>
		<Button
			type="button"
			variant="secondary"
			class={ACTION}
			disabled={!canReveal || revealing || placeKnown || placeOnlyYou}
			aria-pressed={(placeKnown && !placeOnlyYou) || undefined}
			title={placeOnlyYou
				? t.who.keptFromPlayers(placeName)
				: placeKnown
					? t.who.known(placeName)
					: undefined}
			aria-busy={revealing || undefined}
			aria-expanded={tap.asks ? askingPlace : undefined}
			onclick={() => (tap.asks ? (askingPlace = !askingPlace) : onReveal(tap.confirmed))}
		>
			<EyeIcon aria-hidden="true" />
			{t.dock.revealPlace}
		</Button>
		<Button
			type="button"
			variant="secondary"
			class={ACTION}
			aria-expanded={locationOpen}
			onclick={() => (locationOpen = !locationOpen)}
		>
			<MapPinPlusIcon aria-hidden="true" />
			{t.actionLabels.createChildLocation}
		</Button>
		<Button
			type="button"
			variant="secondary"
			class={ACTION}
			aria-expanded={noteOpen}
			onclick={onToggleNote}
		>
			<NotebookPenIcon aria-hidden="true" />
			{t.actionLabels.quickNote}
		</Button>
	</div>

	{#if !canReveal}
		<p class="text-meta text-muted md:order-last">{t.who.revealNeedsSession}</p>
	{/if}
	{#if aiOff}
		<LoremasterFace face="asleep" sentence={t.dock.npcWithoutModel} class="md:order-last" />
	{/if}
</div>
