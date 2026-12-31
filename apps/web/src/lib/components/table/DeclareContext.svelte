<script lang="ts">
	/**
	 * #72's declaration widget, rebuilt here because it never shipped a UI in apps/web (only
	 * `declareContextAndPin` in packages/warm exists) and #73 cannot be demonstrated without
	 * one: "an autocomplete over place-typed entities surfaced from a context chip, not a
	 * free-text box a model has to parse into an entity id" (e1-table-layout.html's own
	 * lock-in). Filtering the place list is a client-side substring match over the small,
	 * already-loaded candidate set - genuinely zero milliseconds, faster than the instant
	 * lane's own 100 ms budget, because there is no round trip at all until submit.
	 *
	 * Issue #286, decision O4 = B: the session field is the campaign's own logged
	 * sessions, the GM's data, so it becomes the combobox. The place field above it is
	 * left alone on purpose: it is already a search box over a filtered list, which is
	 * what the combobox is, and #73's lock-in names that surfaced-from-a-context-chip
	 * autocomplete specifically. Folding it into the shared control would be a second
	 * change to a surface this issue was not asked to touch, so it is filed rather than
	 * done here.
	 *
	 * **Without JavaScript this form does nothing, on purpose, and that has not changed.**
	 * Like `QuickNoteForm.svelte` next to it, it has no `action`: `onsubmit` cancels the
	 * event and the table page declares the context over `fetch`. No `<noscript>`
	 * fallback, because there is no server action for one to post to.
	 */
	import { resolve } from '$app/paths';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Combobox } from '#lib/components/ui/combobox/index.ts';
	import OnlyYou from '#lib/components/table/OnlyYou.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import type { EntityRef, SessionRef } from './types';

	let {
		universeSlug,
		places,
		sessions,
		initialPlaceId,
		initialSessionId,
		locale,
		pending = false,
		onDeclare,
		onCancel
	}: {
		universeSlug: string;
		places: EntityRef[];
		sessions: SessionRef[];
		initialPlaceId: string | null;
		initialSessionId: string | null;
		locale: Locale;
		/** #497 (V11): true while the parent's own `fetch` to `/table/context` is in
		 * flight - threaded in rather than tracked locally, since the request itself is
		 * made by the page, not by this form. */
		pending?: boolean;
		onDeclare: (input: { placeEntityId: string | null; sessionEntityId: string | null }) => void;
		/** Absent where the form is the page's one thing to do: there is nothing to go back to. */
		onCancel?: () => void;
	} = $props();

	const t = $derived(messages(locale).table.declareContext);
	const tControls = $derived(messages(locale).controls);

	// "No session" stays a real row rather than a cleared field: it is an answer a GM
	// gives on purpose, the same way the old <select>'s first <option> was.
	const NO_SESSION = '';
	const sessionOptions = $derived([
		{ value: NO_SESSION, label: t.noSessionOption },
		...sessions.map((session) => {
			const label = session.ordinal === null ? session.name : `${session.ordinal}. ${session.name}`;
			return {
				value: session.id,
				label: session.onlyYou ? messages(locale).table.onlyYouNamed(label) : label
			};
		})
	]);

	let placeQuery = $state('');
	let selectedPlaceId = $state(initialPlaceId);
	let selectedSessionId = $state(initialSessionId ?? NO_SESSION);

	const filteredPlaces = $derived(
		placeQuery.trim().length === 0
			? places
			: places.filter((place) => place.name.toLowerCase().includes(placeQuery.trim().toLowerCase()))
	);

	function submit(event: SubmitEvent) {
		event.preventDefault();
		onDeclare({ placeEntityId: selectedPlaceId, sessionEntityId: selectedSessionId || null });
	}
</script>

<form
	onsubmit={submit}
	class="flex flex-col gap-3 rounded-surface bg-panel p-5"
	aria-label={t.formLabel}
>
	{#if places.length === 0}
		<!-- Nothing to declare yet: the way on is to write a place. -->
		<p class="text-center text-body text-ink-2">{t.noPlaces}</p>
		<!-- eslint-disable svelte/no-navigation-without-resolve -- the path is resolved -->
		<Button href="{resolve(`w/${universeSlug}/entries/new`)}?kind=place" class="min-h-13">
			{t.writePlace}
		</Button>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{#if onCancel}
			<Button type="button" variant="secondary" class="h-11" onclick={onCancel}>
				{t.cancel}
			</Button>
		{/if}
	{:else}
		<div class="flex flex-col gap-1">
			<label for="table-place-query" class="font-display text-head text-ink">
				{t.whereArePlayers}
			</label>
			<Input
				id="table-place-query"
				type="text"
				bind:value={placeQuery}
				placeholder={t.placePlaceholder}
				class="h-14 text-title"
				autocomplete="off"
			/>
			<ul
				class="grid max-h-[36dvh] gap-2 overflow-y-auto p-0.5 sm:grid-cols-2 md:max-h-[44dvh]"
				role="listbox"
				aria-label={t.placeCandidatesLabel}
			>
				{#each filteredPlaces as place (place.id)}
					<!-- A list box owns its options: the item between them is layout. -->
					<li role="presentation">
						<Button
							type="button"
							variant="ghost"
							role="option"
							aria-selected={selectedPlaceId === place.id}
							onclick={() => (selectedPlaceId = place.id)}
							class={[
								'h-auto min-h-14 w-full justify-start gap-3 rounded-lg px-3 text-left font-serif text-title whitespace-normal',
								selectedPlaceId === place.id ? 'bg-selected hover:bg-selected' : 'bg-control'
							].join(' ')}
						>
							<KindSymbol kind="place" />
							{place.name}
							{#if place.onlyYou}
								<OnlyYou {locale} />
							{/if}
						</Button>
					</li>
				{:else}
					<li class="col-span-full px-2 py-1 text-meta text-muted">{t.noPlaceMatch(placeQuery)}</li>
				{/each}
			</ul>
		</div>

		<div class="flex flex-col gap-1">
			<label for="table-session" class="text-body font-semibold text-ink">
				{t.sessionLabel}
			</label>
			<Combobox
				id="table-session"
				bind:value={selectedSessionId}
				options={sessionOptions}
				placeholder={t.noSessionOption}
				searchPlaceholder={tControls.search}
				emptyText={tControls.noMatch}
			/>
		</div>

		<div class="flex justify-end gap-2">
			{#if onCancel}
				<Button type="button" variant="secondary" class="h-11" onclick={onCancel}>
					{t.cancel}
				</Button>
			{/if}
			<Button
				type="submit"
				class={onCancel ? 'h-12' : 'min-h-14 flex-1'}
				disabled={!selectedPlaceId}
				busy={pending}
				busyLabel={t.declaring}
			>
				{t.declare}
			</Button>
		</div>
	{/if}
</form>
